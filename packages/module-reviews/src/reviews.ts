import {
  anyOf,
  cleanPhoto,
  type CoreServices,
  deleteFiles,
  invalid,
  isDuplicate,
  newId,
  notAllowed,
  notFound,
  type OwnChanges,
  type OwnDb,
  type Person,
  type ProductAddition,
  runEach,
  type Selectable,
  sql,
  stableUuid,
  touchProducts,
} from "@moduler/sdk/feature";
import type { z } from "@moduler/sdk";
import type { ReviewPage, Review as ShownReview } from "./shown.ts";
import type { settings } from "./settings.ts";
import type { ReviewTable, ReviewTables } from "./tables.ts";

const PHOTO = { maxMegabytes: 8, width: 1200 };
export const MAX_REVIEW_PHOTOS = 3;

/** What a customer sends about one line of their order. */
export interface SubmittedReview {
  line_id: string;
  rating: number;
  title?: string;
  body: string;
  display_name: string;
  publish_consent: boolean;
  /** In base64. */
  photos: string[];
}

/** What the token of a link gives. */
const INVITATION = "review";
const DAY_MS = 86_400_000;
/** How late a request may be: longer than an outage, short enough not to surprise anyone. */
const GRACE_MS = 2 * DAY_MS;

type Db = OwnDb<ReviewTables>;

interface Dependencies extends Pick<
  CoreServices,
  "queue" | "files" | "links" | "events" | "orders"
> {
  db: Db;
  changes: OwnChanges<ReviewTables>;
  settings: z.output<typeof settings>;
}

/** What the customers think of the products. An operator reads each review before it is shown. */
export class Reviews {
  private readonly deps: Dependencies;

  /** @param deps The database, where the photos go, and what an operator chose. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /**
   * Ask for a review of the orders that were delivered some days ago.
   *
   * @param now The current time.
   */
  async ask(now: Date = new Date()): Promise<void> {
    const { orders, events, settings } = this.deps;
    const end = new Date(now.getTime() - settings.askAfterDays * DAY_MS);
    const delivered = await orders.delivered(new Date(end.getTime() - GRACE_MS), end);
    await runEach(
      delivered.map(
        ({ id, number, subject_id, customer_id }) =>
          () =>
            events.publish({
              ...{ name: "review.requested", subjectId: subject_id, customerId: customer_id },
              eventId: stableUuid(`review.requested:${id}`),
              properties: { order_id: id, order_number: number },
            }),
      ),
    );
  }

  /** @param orderId An order. @param locale A language. @returns The address where its customer writes. */
  invite(orderId: string, locale: string): string {
    const { links, settings } = this.deps;
    return links.link(locale, "review", INVITATION, orderId, settings.linkDays);
  }

  /**
   * List what a review link lets its holder review.
   *
   * @param token The token of the link.
   * @returns The lines that nobody reviewed yet; null when the link is not valid.
   */
  async open(token: string): Promise<{ id: string; title: string }[] | null> {
    const lines = await this.#invited(token);
    return lines && lines.map(({ id, title }) => ({ id, title }));
  }

  /**
   * Keep reviews until an operator reads them.
   *
   * @param token The token of the link.
   * @param locale The language of the reviews.
   * @param submitted One review per line.
   * @throws {StoreError} If the link, a line or a photo is not valid.
   */
  async submit(
    token: string,
    locale: string,
    submitted: readonly SubmittedReview[],
  ): Promise<void> {
    const lines = await this.#invited(token);
    if (!lines) throw notAllowed("This review link is not valid");
    const products = new Map(lines.map(({ id, product_id }) => [id, product_id]));
    const named = new Set(submitted.map(({ line_id }) => line_id));
    if (
      named.size !== submitted.length ||
      submitted.some(({ line_id }) => !products.has(line_id))
    ) {
      throw invalid("Review each product of the order once");
    }
    if (submitted.some(({ photos }) => photos.length > MAX_REVIEW_PHOTOS)) {
      throw invalid(`Send up to ${MAX_REVIEW_PHOTOS} photos per review`);
    }
    const reviews: (SubmittedReview & { id: string; files: Buffer[] })[] = [];
    // One review at a time: a photo takes much memory while it is drawn again.
    for (const review of submitted) {
      const cleaned = await Promise.all(
        review.photos.map((photo) => cleanPhoto(Buffer.from(photo, "base64"), PHOTO)),
      );
      reviews.push({
        ...review,
        id: newId("review"),
        files: cleaned.map(({ content }) => content),
      });
    }
    const { files, changes } = this.deps;
    const keys = reviews.flatMap(({ id, files: photos }) =>
      photos.map((_photo, index) => keyOf(id, index + 1)),
    );
    try {
      const photos: { review_id: string; position: number; file_key: string; url: string }[] = [];
      for (const { id, files: contents } of reviews) {
        for (const [index, content] of contents.entries()) {
          const position = index + 1;
          const file_key = keyOf(id, position);
          const url = await files.save(file_key, content, "image/webp");
          photos.push({ review_id: id, position, file_key, url });
        }
      }
      await changes.run(async (db) => {
        await db
          .insertInto("review")
          .values(
            reviews.map((review) => ({
              ...{ id: review.id, order_line_id: review.line_id, locale },
              product_id: products.get(review.line_id)!,
              ...{ rating: review.rating, title: review.title ?? null, body: review.body },
              ...{ display_name: review.display_name, publish_consent: review.publish_consent },
            })),
          )
          .execute();
        if (photos.length > 0) await db.insertInto("review_photo").values(photos).execute();
      });
    } catch (error) {
      await files.remove(keys);
      // The same form was sent twice at the same moment.
      if (isDuplicate(error)) throw notAllowed("This review link is not valid");
      throw error;
    }
  }

  /**
   * Publish or reject a review.
   *
   * @param id The review.
   * @param decision What the operator decides.
   * @param operatorId Who decides.
   * @throws {StoreError} If the customer did not agree to the publication.
   */
  async moderate(
    id: string,
    decision: "PUBLISHED" | "REJECTED",
    operatorId: string,
  ): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const review = await db
        .selectFrom("review")
        .select(["product_id", "publish_consent"])
        .where("id", "=", id)
        .forUpdate()
        .executeTakeFirst();
      if (!review) throw notFound("Unknown review");
      if (decision === "PUBLISHED" && !review.publish_consent) {
        throw notAllowed("The customer did not agree to the publication of this review");
      }
      await db
        .updateTable("review")
        .set({ status: decision, moderated_by: operatorId, moderated_at: new Date() })
        .where("id", "=", id)
        .execute();
      // The page of the product shows the average.
      await touchProducts(db, [review.product_id]);
    });
  }

  /** @param search Which ones. @returns The reviews, the oldest first, with their photos. */
  async list(search: { status: Selectable<ReviewTable>["status"]; limit: number; offset: number }) {
    const { db } = this.deps;
    const found = db.selectFrom("review").where("status", "=", search.status);
    const [rows, { count }] = await Promise.all([
      found
        .selectAll()
        .orderBy("created_at")
        .orderBy("id")
        .limit(search.limit)
        .offset(search.offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const photos = await this.#photosOf(rows.map(({ id }) => id));
    return { reviews: rows.map((row) => ({ ...row, photos: photos.get(row.id) ?? [] })), count };
  }

  /**
   * List the published reviews of a product, those with photos first.
   *
   * @param productId The product.
   * @param page Which ones.
   * @returns The reviews, how many there are and their average.
   */
  async published(productId: string, page: { limit: number; offset: number }): Promise<ReviewPage> {
    const { db } = this.deps;
    const published = db
      .selectFrom("review")
      .where("product_id", "=", productId)
      .where("status", "=", "PUBLISHED");
    const [rows, summary] = await Promise.all([
      published
        .selectAll()
        .orderBy(
          ({ exists, selectFrom }) =>
            exists(
              selectFrom("review_photo")
                .select("review_id")
                .whereRef("review_id", "=", "review.id"),
            ),
          "desc",
        )
        .orderBy("created_at", "desc")
        .orderBy("id")
        .limit(page.limit)
        .offset(page.offset)
        .execute(),
      published
        .select([
          sql<number>`count(*)`.as("count"),
          sql<number | null>`round(avg(rating), 2)`.as("average"),
        ])
        .executeTakeFirstOrThrow(),
    ]);
    const photos = await this.#photosOf(rows.map(({ id }) => id));
    return { ...summary, reviews: rows.map((row) => describe(row, photos.get(row.id) ?? [])) };
  }

  /** @param db A transaction. @param ids The reviews to delete, with their photos. */
  async remove(db: Db, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const photos = await db
      .selectFrom("review_photo")
      .select("file_key")
      .where("review_id", "=", anyOf(ids))
      .execute();
    const removed = await db
      .deleteFrom("review")
      .where("id", "=", anyOf(ids))
      .returning(["product_id", "status"])
      .execute();
    const shown = removed.filter(({ status }) => status === "PUBLISHED");
    await touchProducts(db, [...new Set(shown.map(({ product_id }) => product_id))]);
    if (photos.length > 0) {
      const keys = photos.map(({ file_key }) => file_key);
      await this.deps.queue.send(db, deleteFiles, { keys });
    }
  }

  /** @param id A review that an operator deletes. */
  async removeOne(id: string): Promise<void> {
    await this.deps.changes.run((db) => this.remove(db, [id]));
  }

  /** @param db A transaction. @param orderIds Orders whose reviews go. */
  async removeOf(db: Db, orderIds: readonly string[]): Promise<void> {
    const reviews = await this.ofOrders(db, orderIds);
    await this.remove(
      db,
      reviews.map(({ id }) => id),
    );
  }

  /** @param db The database. @param orderIds Orders. @returns What their customers wrote. */
  async ofOrders(db: Db, orderIds: Person["orderIds"]): Promise<Selectable<ReviewTable>[]> {
    return db
      .selectFrom("review")
      .innerJoin("order_line", "order_line.id", "review.order_line_id")
      .selectAll("review")
      .where("order_line.order_id", "=", anyOf(orderIds))
      .execute();
  }

  /** @param db The database. @param ids Products. @returns The published ratings of each one. */
  async ratings(db: Db, ids: readonly string[]): Promise<Map<string, ProductAddition>> {
    const rows = await db
      .selectFrom("review")
      .select([
        "product_id",
        sql<number>`count(*)`.as("count"),
        sql<number>`round(avg(rating), 2)`.as("average"),
      ])
      .where("product_id", "=", anyOf(ids))
      .where("status", "=", "PUBLISHED")
      .groupBy("product_id")
      .execute();
    return new Map(rows.map(({ product_id, ...rating }) => [product_id, { rating }]));
  }

  /** @param token The token of a link. @returns What was bought and can be reviewed, or null. */
  async #invited(token: string) {
    const orderId = this.deps.links.verify(INVITATION, token);
    if (!orderId) return null;
    const lines = await this.deps.db
      .selectFrom("order_line as line")
      .leftJoin("review", "review.order_line_id", "line.id")
      .select(["line.id", "line.title", "line.product_id"])
      .where("line.order_id", "=", orderId)
      .where("review.id", "is", null)
      .orderBy("line.position")
      .execute();
    const known = lines.flatMap(({ product_id, ...line }) =>
      product_id ? [{ ...line, product_id }] : [],
    );
    return known.length > 0 ? known : null;
  }

  /** @param ids Reviews. @returns The addresses of their photos. */
  async #photosOf(ids: readonly string[]): Promise<Map<string, string[]>> {
    if (ids.length === 0) return new Map();
    const rows = await this.deps.db
      .selectFrom("review_photo")
      .select(["review_id", "url"])
      .where("review_id", "=", anyOf(ids))
      .orderBy("position")
      .execute();
    const own = Map.groupBy(rows, ({ review_id }) => review_id);
    return new Map([...own].map(([id, photos]) => [id, photos.map(({ url }) => url)]));
  }
}

/** @param id A review. @param position A photo of it. @returns The name of the file. */
const keyOf = (id: string, position: number) => `reviews/${id}-${position}.webp`;

/** @param review A review. @param photos Its photos. @returns What the visitors see of it. */
function describe(review: Selectable<ReviewTable>, photos: string[]): ShownReview {
  const { id, rating, title, body, display_name, locale, created_at } = review;
  return {
    ...{ id, rating, title, body, display_name, locale, photos },
    created_at: created_at.toISOString(),
  };
}

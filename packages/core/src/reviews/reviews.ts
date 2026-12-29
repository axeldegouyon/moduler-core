import type { ReviewPage, Review as ShownReview } from "@moduler/config/shop";
import { type Selectable, sql } from "kysely";
import type { Changes } from "../platform/changes.js";
import { hashToken, randomToken } from "../platform/crypto.js";
import { anyOf, type Db } from "../platform/database.js";
import { invalid, notAllowed, notFound } from "../platform/errors.js";
import type { FileStore } from "../platform/files.js";
import { newId } from "../platform/ids.js";
import { cleanPhoto } from "../platform/photo.js";
import { touchProducts } from "../tags/index.js";
import type { ReviewTable } from "./tables.js";

const DAY_MS = 86_400_000;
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

interface Dependencies {
  db: Db;
  changes: Changes;
  files: FileStore;
}

/** What the customers think of the products. An operator reads each review before it is shown. */
export class Reviews {
  /** @param deps The database and where the photos go. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Create the link that lets the customer of an order write. A link that was not used is
   * replaced, because only its hash is kept.
   *
   * @param orderId The order.
   * @param days How long the link works.
   * @returns The token of the link, or null when the order was already reviewed.
   */
  async invite(orderId: string, days: number): Promise<string | null> {
    const token = randomToken();
    const values = {
      token_hash: hashToken(token),
      expires_at: new Date(Date.now() + days * DAY_MS),
    };
    const written = await this.deps.db
      .insertInto("review_invite")
      .values({ order_id: orderId, ...values })
      .onConflict((conflict) =>
        conflict.column("order_id").doUpdateSet(values).where("review_invite.used_at", "is", null),
      )
      .returning("order_id")
      .executeTakeFirst();
    return written ? token : null;
  }

  /**
   * List what a review link lets its holder review.
   *
   * @param token The token of the link.
   * @returns The lines that were bought, or null when the link is not valid.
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
        const { numUpdatedRows } = await db
          .updateTable("review_invite")
          .set({ used_at: new Date() })
          .where("token_hash", "=", hashToken(token))
          .where("used_at", "is", null)
          .where("expires_at", ">", new Date())
          .executeTakeFirst();
        if (!numUpdatedRows) throw notAllowed("This review link is not valid");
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

  /**
   * Delete reviews and their photos. The photos go first: if one could not be deleted, its review
   * still says where it is.
   *
   * @param ids The reviews.
   */
  async remove(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const { db, files, changes } = this.deps;
    const photos = await db
      .selectFrom("review_photo")
      .select("file_key")
      .where("review_id", "=", anyOf(ids))
      .execute();
    await files.remove(photos.map(({ file_key }) => file_key));
    await changes.run(async (transaction) => {
      const removed = await transaction
        .deleteFrom("review")
        .where("id", "=", anyOf(ids))
        .returning(["product_id", "status"])
        .execute();
      const shown = removed.filter(({ status }) => status === "PUBLISHED");
      await touchProducts(transaction, [...new Set(shown.map(({ product_id }) => product_id))]);
    });
  }

  /** @param token The token of a link. @returns What was bought and still exists, or null. */
  async #invited(token: string) {
    const lines = await this.deps.db
      .selectFrom("review_invite as invite")
      .innerJoin("order_line as line", "line.order_id", "invite.order_id")
      .select(["line.id", "line.title", "line.product_id"])
      .where("invite.token_hash", "=", hashToken(token))
      .where("invite.used_at", "is", null)
      .where("invite.expires_at", ">", new Date())
      .orderBy("line.position")
      .execute();
    if (lines.length === 0) return null;
    return lines.flatMap(({ product_id, ...line }) =>
      product_id ? [{ ...line, product_id }] : [],
    );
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

  /** @param before Forget the links that ended before then. */
  async purge(before: Date): Promise<void> {
    await this.deps.db.deleteFrom("review_invite").where("expires_at", "<", before).execute();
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

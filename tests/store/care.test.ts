import { sql } from "kysely";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { type Bought, expectOk, reviewToken, TestStore } from "../support/index.js";

const EMAIL = "shopper@example.com";
const DAY = 86_400_000;
const TEN_PERCENT = {
  ...{ name: "TEN", status: "ACTIVE", kind: "PERCENT", value: 10, applies_to: "ITEMS" },
  is_automatic: false,
};

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

const buy = async (about = {}) => {
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }], {
    ...{ provider: "sandbox", ...about },
  });
  await store.work();
  return order;
};
/** Opens the link of an email that asks for a review. */
const reviewer = async (order: Bought) => {
  const token = reviewToken(store, order.id);
  const { lines } = expectOk(await store.shopper.post("/store/reviews/lookup", { token })).data;
  const review = {
    ...{ line_id: lines[0].id, rating: 5, body: "Great", display_name: "Sam" },
    ...{ publish_consent: true, photos: [] },
  };
  return (over: object = {}) =>
    store.shopper.post("/store/reviews?locale=en", { token, reviews: [{ ...review, ...over }] });
};
/** The columns of the database that hold a text. */
const holders = async (text: string): Promise<string[]> => {
  const { rows } = await sql<{ table_name: string; column_name: string }>`
    select c.table_name, c.column_name from information_schema.columns c
    join information_schema.tables t using (table_schema, table_name)
    where c.table_schema in ('public', 'pgboss') and t.table_type = 'BASE TABLE'
      and c.table_name <> 'test_email' and c.data_type in ('text', 'jsonb')`.execute(store.db);
  const found = await Promise.all(
    rows.map(async ({ table_name, column_name }) => {
      const table = sql.id(table_name);
      const known = await sql`select 1 from ${table}
        where ${sql.id(column_name)}::text ilike ${`%${text}%`} limit 1`
        .execute(store.db)
        .catch(() => ({ rows: [] }));
      return known.rows.length > 0 ? [`${table_name}.${column_name}`] : [];
    }),
  );
  return found.flat();
};

const reviews = () => store.tables("reviews").selectFrom("review").selectAll().execute();

it("refuses to publish a product without what the law asks to say of it", async () => {
  const owner = await store.operator();
  const product = {
    ...{ handle: "unsafe", status: "PUBLISHED", texts: { en: { title: "Unsafe" } } },
    variants: [
      {
        ...{ sku: "UNSAFE", title: "One", prices: [{ currency_code: "eur", amount: 5 }] },
        modules: { physical: { weightG: 100 } },
      },
    ],
  };
  const refused = await owner.post("/admin/products", product);
  expect(refused.status).toBe(400);
  expect(refused.data.message).toContain("manufacturer_name");
  expect((await owner.post("/admin/products", { ...product, status: "DRAFT" })).status).toBe(201);
});

it("shows only the claims that somebody approved", async () => {
  const owner = await store.operator();
  const path = "/store/products/by-handle/sample-mug";
  const shown = (await store.shopper.get(path)).data;
  expect(shown.claims).toEqual([]);
  expect(shown.safety).toMatchObject({ identifier: "MUG-2026", warnings: "Hot content." });
  const { product } = (await owner.get(`/admin/products/${shown.id}`)).data;
  const [proven, other] = ["Dishwasher safe", "Unbreakable"].map((text) =>
    product.claims.find((claim: { claim_text: string }) => claim.claim_text === text),
  );
  expect((await owner.post(`/admin/claims/${proven.id}/approve`)).status).toBe(204);
  // Nobody can approve what has no proof.
  expect((await owner.post(`/admin/claims/${other.id}/approve`)).status).toBe(400);
  await store.work();
  expect((await store.shopper.get(path)).data.claims).toEqual(["Dishwasher safe"]);
});

it("publishes a moderated review whose photo lost its metadata", async () => {
  const order = await buy();
  const photo = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "red" },
  })
    .withExif({ IFD0: { Copyright: "private-metadata" } })
    .jpeg()
    .toBuffer();
  expect(photo.includes("private-metadata")).toBe(true);
  const photos = [photo.toString("base64")];
  const script = Buffer.from("<svg onload='alert(1)'/>").toString("base64");
  const review = await reviewer(order);
  expect((await review({ photos: [script] })).status).toBe(400);
  expect((await review({ photos })).status).toBe(201);
  expect((await review({ photos })).status).toBe(400);
  const [saved] = await reviews();
  const url = `/store/reviews/products/${saved!.product_id}`;
  expect((await store.shopper.get(url)).data.count).toBe(0);
  const manager = await store.operator("MANAGER");
  expectOk(await manager.post(`/admin/reviews/${saved!.id}`, { decision: "PUBLISHED" }));
  const shown = (await store.shopper.get(url)).data;
  expect(shown).toMatchObject({ count: 1, average: 5, reviews: [{ display_name: "Sam" }] });
  const kept = (await store.tables("reviews").selectFrom("review_photo").selectAll().execute())[0]!;
  const { files } = store.core.platform;
  expect((await files.read(kept.file_key)).includes("private-metadata")).toBe(false);
  expect((await manager.delete(`/admin/reviews/${saved!.id}`)).status).toBe(204);
  await store.work();
  await expect(files.read(kept.file_key)).rejects.toThrow();
});

it("applies one code per order, and says why a code is refused", async () => {
  const manager = await store.operator("MANAGER");
  const promotion = async (code: string, over = {}) => {
    const body = { ...TEN_PERCENT, name: code, ...over };
    const { id } = expectOk(await manager.post("/admin/promotions", body)).data;
    expectOk(await manager.post(`/admin/promotions/${id}/codes`, { code }));
    return id as string;
  };
  const ten = await promotion("TEN");
  await promotion("OTHER");
  await promotion("OLD", { ends_at: "2020-01-01T00:00:00Z" });
  const cart = await store.shopper.cart([{ sku: "MUG", quantity: 1 }]);
  const apply = async (code: string, id = cart.id) =>
    (await store.shopper.post(`/store/carts/${id}/code`, { code })).data;
  expect((await apply("NOPE")).reason).toBe("UNKNOWN");
  expect((await apply("OLD")).reason).toBe("EXPIRED");
  expect((await apply("ten")).cart).toMatchObject({ code: "TEN", discount_total: 2 });
  expect((await apply("OTHER")).cart).toMatchObject({ code: "OTHER", discount_total: 2 });

  const theirs = { email: "someone@example.com" };
  const { code } = (
    await manager.post(`/admin/promotions/${ten}/coupons`, { ...theirs, reason: "gift", days: 7 })
  ).data;
  expect((await apply(code)).reason).toBe("OTHER_EMAIL");
  const own = await store.shopper.cart([{ sku: "MUG", quantity: 1 }], { ...theirs, code });
  expect(own.discount_total).toBe(2);
  await store.shopper.ship(own.id);
  expect((await store.shopper.pay(own.id)).data.status).toBe("PLACED");
  const again = await store.shopper.cart([{ sku: "MUG", quantity: 1 }], theirs);
  expect((await apply(code, again.id)).reason).toBe("USED_UP");
});

it("exports, then erases, a person who confirms by email", async () => {
  const subject = randomUUID();
  const order = await buy({ email: "Shopper@Example.com", subject });
  await store.shopper.cart([{ sku: "MUG", quantity: 1 }], { email: "SHOPPER@example.com" });
  const contact = {
    ...{ email: EMAIL, locale: "en", subject_id: subject, opt_in: true },
    ...{ source: "newsletter", policy_version: "1" },
  };
  expect((await store.shopper.post("/store/contacts", contact)).status).toBe(204);
  const confirm = async (kind: "EXPORT" | "ERASE") => {
    const asked = { email: EMAIL, kind, locale: "en" };
    expect((await store.shopper.post("/store/privacy-requests", asked)).status).toBe(202);
    const { confirm_url } = (await store.sent("privacy_confirm")).at(-1)!;
    const token = String(confirm_url).split("#token=")[1];
    return store.shopper.post("/store/privacy-requests/confirm", { token });
  };
  const exported = (await confirm("EXPORT")).data.data;
  expect(exported.orders).toHaveLength(1);
  // What the modules know is there too.
  expect(Object.keys(exported)).toEqual(expect.arrayContaining(["parcels", "returns", "reviews"]));
  expect(exported.events.length).toBeGreaterThan(1);
  await store.work();

  expect((await confirm("ERASE")).data).toEqual({ kind: "ERASE", data: null });
  await store.work();
  expect(await holders(subject)).toEqual([]);
  // The order and its invoice are kept by law; nothing else names them.
  const kept = ["order.email", "invoice.content", "search_entry.words"];
  const found = (
    await store.db.selectFrom("search_entry").select(["kind", "words"]).execute()
  ).filter(({ words }) => words.includes(EMAIL));
  expect(found.map(({ kind }) => kind)).toEqual(["ORDER"]);
  expect((await holders(EMAIL)).filter((place) => !kept.includes(place))).toEqual([]);
  expect((await store.features.orders.read(order.id)).email).toBe(EMAIL);
  // An import does not bring them back.
  expect([...(await store.features.privacy.erased([EMAIL]))]).toEqual([EMAIL]);
});

it("deletes an order and all it holds once its legal period ends, and not before", async () => {
  const { retention, orders } = store.features;
  const order = await buy();
  const recent = await buy({ email: "recent@example.com" });
  expect((await (await reviewer(order))()).status).toBe(201);
  await store.work();
  const years = (count: number) => new Date(Date.now() + count * 365.25 * DAY);
  await retention.run(years(9.9));
  expect(await orders.read(order.id)).toBeTruthy();
  expect(await reviews()).toHaveLength(1);

  await store.db
    .updateTable("order")
    .set({ updated_at: years(-11) })
    .where("id", "=", order.id)
    .execute();
  await retention.run(new Date());
  const left = await store.db.selectFrom("order").select("id").execute();
  expect(left).toEqual([{ id: recent.id }]);
  // Then no table keeps who bought.
  await store.work();
  expect(await holders(EMAIL)).toEqual([]);
});

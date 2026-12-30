import { afterAll, beforeAll, expect, it } from "vitest";
import { readStock } from "../../packages/module-product-physical/src/stock/stock.js";
import type { PhysicalDb } from "../../packages/module-product-physical/src/tables.js";
import { TestStore } from "../support/index.js";

let store: TestStore;
beforeAll(async () => {
  store = await TestStore.open({ catalog: null });
});
afterAll(() => store?.close());

const physical = () => store.own("product-physical");
const own = () => store.tables("product-physical");
/** Runs a change of the module, whose transaction knows its tables. */
const change = <T>(work: (db: PhysicalDb) => Promise<T>) =>
  store.core.platform.changes.run((db) =>
    work(store.features.installed.get("product-physical")!.scope(db) as unknown as PhysicalDb),
  );

let number = 0;
/** Creates an order with one line, and a variant with some stock. */
async function prepare(on_hand: number | null) {
  const { db } = store;
  const { stock } = physical();
  number += 1;
  const product_id = `prod_${number}`;
  const variant_id = `var_${number}`;
  await db
    .insertInto("product")
    .values({ id: product_id, handle: product_id, kind: "physical" })
    .execute();
  await db.insertInto("variant").values({ id: variant_id, product_id, title: "One" }).execute();
  const location_id = await stock.mainPlace();
  await stock.set([{ variant_id, location_id, on_hand }]);
  return { variant_id, location_id };
}

/** Creates an order with a line of this variant. */
async function orderLine(variant_id: string): Promise<string> {
  const { db } = store;
  number += 1;
  const id = String(number);
  const amounts = { discount_total: 0, tax_total: 0, total: 1 };
  await db
    .insertInto("order")
    .values({
      ...{ id: `order_${id}`, email: "a@example.com", locale: "en", region_id: "main" },
      ...{ currency_code: "eur", subject_id: "s", item_total: 1, shipping_total: 0, ...amounts },
    })
    .execute();
  await db
    .insertInto("order_line")
    .values({
      ...{ id: `line_${id}`, order_id: `order_${id}`, position: 0, variant_id, kind: "physical" },
      ...{ title: "One", quantity: 1, current_quantity: 1, unit_price: 1, vat_rate: 0, ...amounts },
    })
    .execute();
  return `line_${id}`;
}

const left = async (variant_id: string) =>
  (await readStock(own() as never, [variant_id])).get(variant_id);

it("never sells the same unit twice", async () => {
  const { variant_id } = await prepare(5);
  const lines = await Promise.all(Array.from({ length: 12 }, () => orderLine(variant_id)));
  const { stock } = physical();
  const results = await Promise.allSettled(
    lines.map((order_line_id) =>
      change((db) => stock.reserve(db, [{ order_line_id, variant_id, quantity: 1 }])),
    ),
  );
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(5);
  expect(await left(variant_id)).toBe(0);
});

it("takes what is shipped out of the stock, and gives back what is cancelled", async () => {
  const { variant_id, location_id } = await prepare(5);
  const order_line_id = await orderLine(variant_id);
  const { stock } = physical();
  const need = (quantity: number) => [{ order_line_id, variant_id, quantity }];
  await change((db) => stock.reserve(db, need(4)));
  expect(await left(variant_id)).toBe(1);
  await change((db) => stock.ship(db, need(1)));
  await change((db) => stock.release(db, need(1)));
  const level = () =>
    own()
      .selectFrom("stock_level")
      .select(["on_hand", "reserved"])
      .where("variant_id", "=", variant_id)
      .executeTakeFirst();
  expect(await level()).toEqual({ on_hand: 4, reserved: 2 });
  // More than what is left changes nothing else.
  await change((db) => stock.release(db, need(10)));
  expect(await level()).toEqual({ on_hand: 4, reserved: 0 });
  expect(
    await own()
      .selectFrom("stock_reservation")
      .selectAll()
      .where("order_line_id", "=", order_line_id)
      .execute(),
  ).toEqual([]);
  await change((db) => stock.restock(db, [{ variant_id, quantity: 1 }]));
  expect(await left(variant_id)).toBe(5);
  await stock.set([{ variant_id, location_id, on_hand: null }]);
  expect(await left(variant_id)).toBe(Infinity);
});

it("ships from one place when it can, from several otherwise", async () => {
  const { variant_id } = await prepare(2);
  const { stock } = physical();
  await own().insertInto("stock_location").values({ id: "loc_second", name: "Second" }).execute();
  await stock.set([{ variant_id, location_id: "loc_second", on_hand: 4 }]);
  const reserve = async (quantity: number) => {
    const order_line_id = await orderLine(variant_id);
    await change((transaction) =>
      stock.reserve(transaction, [{ order_line_id, variant_id, quantity }]),
    );
    return own()
      .selectFrom("stock_reservation")
      .select(["location_id", "quantity"])
      .where("order_line_id", "=", order_line_id)
      .orderBy("quantity")
      .execute();
  };
  expect(await reserve(3)).toEqual([{ location_id: "loc_second", quantity: 3 }]);
  expect(await reserve(3)).toMatchObject([{ quantity: 1 }, { quantity: 2 }]);
  await expect(reserve(1)).rejects.toThrow("There is not enough stock left");
});

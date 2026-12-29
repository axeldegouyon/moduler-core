import { afterAll, beforeAll, expect, it } from "vitest";
import { openTestCore, type TestCore } from "../testing.js";
import { readStock } from "./stock.js";

let test: TestCore;
beforeAll(async () => {
  test = await openTestCore();
});
afterAll(() => test?.close());

let number = 0;
/** Creates an order with one line, and a variant with some stock. */
async function prepare(on_hand: number | null) {
  const { db, features } = test.core;
  number += 1;
  const product_id = `prod_${number}`;
  const variant_id = `var_${number}`;
  await db.insertInto("product").values({ id: product_id, handle: product_id }).execute();
  await db.insertInto("variant").values({ id: variant_id, product_id, title: "One" }).execute();
  const location_id = await features.stock.mainPlace();
  await features.stock.set([{ variant_id, location_id, on_hand }]);
  return { variant_id, location_id };
}

/** Creates an order with a line of this variant. */
async function orderLine(variant_id: string): Promise<string> {
  const { db } = test.core;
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
      ...{ id: `line_${id}`, order_id: `order_${id}`, position: 0, variant_id },
      ...{ title: "One", quantity: 1, current_quantity: 1, unit_price: 1, vat_rate: 0, ...amounts },
    })
    .execute();
  return `line_${id}`;
}

const left = async (variant_id: string) =>
  (await readStock(test.core.db, [variant_id])).get(variant_id);

it("never sells the same unit twice", async () => {
  const { variant_id } = await prepare(5);
  const lines = await Promise.all(Array.from({ length: 12 }, () => orderLine(variant_id)));
  const { changes } = test.core.platform;
  const { stock } = test.core.features;
  const results = await Promise.allSettled(
    lines.map((order_line_id) =>
      changes.run((db) => stock.reserve(db, [{ order_line_id, variant_id, quantity: 1 }])),
    ),
  );
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(5);
  expect(await left(variant_id)).toBe(0);
});

it("takes what is shipped out of the stock, and gives back what is cancelled", async () => {
  const { variant_id, location_id } = await prepare(5);
  const order_line_id = await orderLine(variant_id);
  const { changes } = test.core.platform;
  const { stock } = test.core.features;
  const need = (quantity: number) => [{ order_line_id, variant_id, quantity }];
  await changes.run((db) => stock.reserve(db, need(4)));
  expect(await left(variant_id)).toBe(1);
  await changes.run((db) => stock.ship(db, need(1)));
  await changes.run((db) => stock.release(db, need(1)));
  const level = () =>
    test.core.db
      .selectFrom("stock_level")
      .select(["on_hand", "reserved"])
      .where("variant_id", "=", variant_id)
      .executeTakeFirst();
  expect(await level()).toEqual({ on_hand: 4, reserved: 2 });
  // More than what is left changes nothing else.
  await changes.run((db) => stock.release(db, need(10)));
  expect(await level()).toEqual({ on_hand: 4, reserved: 0 });
  expect(
    await test.core.db
      .selectFrom("stock_reservation")
      .selectAll()
      .where("order_line_id", "=", order_line_id)
      .execute(),
  ).toEqual([]);
  await changes.run((db) => stock.restock(db, [{ variant_id, quantity: 1 }]));
  expect(await left(variant_id)).toBe(5);
  await stock.set([{ variant_id, location_id, on_hand: null }]);
  expect(await left(variant_id)).toBe(Infinity);
});

it("ships from one place when it can, from several otherwise", async () => {
  const { variant_id } = await prepare(2);
  const { db, features, platform } = test.core;
  await db.insertInto("stock_location").values({ id: "loc_second", name: "Second" }).execute();
  await features.stock.set([{ variant_id, location_id: "loc_second", on_hand: 4 }]);
  const reserve = async (quantity: number) => {
    const order_line_id = await orderLine(variant_id);
    await platform.changes.run((transaction) =>
      features.stock.reserve(transaction, [{ order_line_id, variant_id, quantity }]),
    );
    return db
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

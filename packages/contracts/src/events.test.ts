import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  BROWSER_EVENTS,
  EVENT_PROPERTIES,
  eventFields,
  InvalidEventError,
  parseEventProperties,
} from "./events.js";

describe("parseEventProperties", () => {
  it("accepts the listed properties", () => {
    const properties = { product_id: "prod_1", value: 12.5, currency: "eur" };
    expect(parseEventProperties("product.viewed", properties)).toEqual(properties);
  });

  it("rejects a property outside the allow-list", () => {
    expect(() =>
      parseEventProperties("product.viewed", { product_id: "prod_1", email: "a@example.com" }),
    ).toThrow(InvalidEventError);
  });

  it("rejects personal data hidden in an identifier", () => {
    expect(() => parseEventProperties("product.viewed", { product_id: "a@example.com" })).toThrow(
      InvalidEventError,
    );
  });

  it("never repeats the rejected value in the error", () => {
    let message = "";
    try {
      parseEventProperties("product.viewed", { product_id: "a@example.com" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("product_id");
    expect(message).not.toContain("example.com");
  });

  it.each(["unknown.event", "toString", "__proto__"])("rejects the unknown event %s", (name) => {
    expect(() => parseEventProperties(name, {})).toThrow(InvalidEventError);
  });

  it("knows the events of the modules", () => {
    const schemas = { "review.requested": z.strictObject(eventFields.orderRef) };
    const properties = { order_id: "order_1", order_number: 7 };
    expect(parseEventProperties("review.requested", properties, schemas)).toEqual(properties);
    expect(() => parseEventProperties("review.requested", properties)).toThrow("unknown event");
  });
});

describe("browser events", () => {
  it("leaves order and customer events to the server", () => {
    expect(BROWSER_EVENTS.every((name) => name in EVENT_PROPERTIES)).toBe(true);
    expect(BROWSER_EVENTS.some((name) => /^(order|subscription|contact)\./.test(name))).toBe(false);
  });
});

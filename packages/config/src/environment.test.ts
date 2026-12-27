import { expect, it } from "vitest";
import { assertEnvironment, storeDomain } from "./environment.js";

const complete = {
  DATABASE_URL: "postgres://db",
  JWT_SECRET: "a",
  COOKIE_SECRET: "b",
  MODULER_SIGNING_SECRET: "c",
  MODULER_ENCRYPTION_KEY: "d",
};

it("names each variable that a store misses to start", () => {
  expect(() => assertEnvironment(complete)).not.toThrow();
  expect(() =>
    assertEnvironment({ ...complete, JWT_SECRET: " ", COOKIE_SECRET: undefined }),
  ).toThrow(/JWT_SECRET: is not set\n.*COOKIE_SECRET: is not set/);
});

it("reads the domain of the store", () => {
  expect(storeDomain({ STORE_DOMAIN: " store.example.com " })).toBe("store.example.com");
  expect(storeDomain({ STORE_DOMAIN: "" })).toBe("localhost:3000");
  expect(() => storeDomain({ STORE_DOMAIN: "https://store.example.com" })).toThrow("STORE_DOMAIN");
});

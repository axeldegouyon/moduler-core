import { expect, it } from "vitest";
import { assertEnvironment, storeDomain, databaseUrl } from "./environment.js";

const complete = {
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

it("gives the database in Docker by default, and reads `require` as PostgreSQL does", () => {
  expect(databaseUrl(undefined)).toContain("@localhost:5442/medusa");
  expect(databaseUrl("")).toBe(databaseUrl(undefined));
  const address = "postgres://me:p%40ss@db.example.com:5432/shop";
  expect(databaseUrl(address)).toBe(address);
  expect(databaseUrl(`${address}?sslmode=verify-full`)).toBe(`${address}?sslmode=verify-full`);
  expect(databaseUrl(`${address}?sslmode=require`)).toBe(
    `${address}?sslmode=require&uselibpqcompat=true`,
  );
});

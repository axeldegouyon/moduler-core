import { expect, it } from "vitest";
import { assertEnvironment, catalogCacheSeconds, databaseUrl, storeDomain } from "./environment.js";

const complete = { MODULER_SIGNING_SECRET: "a", MODULER_ENCRYPTION_KEY: "b" };

it("names each variable that a store misses to start", () => {
  expect(() => assertEnvironment(complete)).not.toThrow();
  expect(() => assertEnvironment({ MODULER_SIGNING_SECRET: " " })).toThrow(
    /MODULER_SIGNING_SECRET: is not set\n.*MODULER_ENCRYPTION_KEY: is not set/,
  );
  expect(() => assertEnvironment({ ...complete, S3_BUCKET: "" })).not.toThrow();
  expect(() => assertEnvironment({ ...complete, S3_BUCKET: "pictures" })).toThrow(
    "S3_FILE_URL: is not set",
  );
});

it("keeps the catalog for five minutes, or for the time of the store", () => {
  expect(catalogCacheSeconds({})).toBe(300);
  expect(catalogCacheSeconds({ CATALOG_CACHE_SECONDS: "" })).toBe(300);
  expect(catalogCacheSeconds({ CATALOG_CACHE_SECONDS: "0" })).toBe(0);
  expect(catalogCacheSeconds({ CATALOG_CACHE_SECONDS: " 60 " })).toBe(60);
  for (const wrong of ["5m", "-1", "1.5"]) {
    expect(() => catalogCacheSeconds({ CATALOG_CACHE_SECONDS: wrong })).toThrow("of seconds");
  }
});

it("reads the domain of the store", () => {
  expect(storeDomain({ STORE_DOMAIN: " store.example.com " })).toBe("store.example.com");
  expect(storeDomain({ STORE_DOMAIN: "" })).toBe("localhost:3000");
  expect(() => storeDomain({ STORE_DOMAIN: "https://store.example.com" })).toThrow("STORE_DOMAIN");
});

it("gives the database in Docker by default, and reads `require` as PostgreSQL does", () => {
  expect(databaseUrl(undefined)).toContain("@localhost:5442/moduler");
  expect(databaseUrl("")).toBe(databaseUrl(undefined));
  const address = "postgres://me:p%40ss@db.example.com:5432/shop";
  expect(databaseUrl(address)).toBe(address);
  expect(databaseUrl(`${address}?sslmode=verify-full`)).toBe(`${address}?sslmode=verify-full`);
  expect(databaseUrl(`${address}?sslmode=require`)).toBe(
    `${address}?sslmode=require&uselibpqcompat=true`,
  );
});

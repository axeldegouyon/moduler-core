import assert from "node:assert/strict";
import { isIP } from "node:net";
import {
  CdnError,
  type CdnVisitors,
  type ContentDeliveryNetwork,
  type OutdatedPages,
} from "@moduler/config";
import { type ContractCase, contractOf } from "@moduler/config/contract";

export type { ContractCase } from "@moduler/config/contract";

/** What the tests of a CDN provide so that the contract can exercise it. */
export interface CdnHarness {
  cdn: ContentDeliveryNetwork;
  /** @param path A page, such as `/fr`. @returns Whether the CDN was told to forget it. */
  hasForgotten(path: string): boolean;
  /**
   * Make the CDN fail from now on.
   *
   * @param how It asks to wait, refuses for good, or does not answer.
   */
  fail(how: "busy" | "refused" | "silent"): void;
  /** What must never be in a message, because it is logged. */
  secrets: readonly string[];
}

const PAGES: OutdatedPages = { paths: ["/", "/fr"], prefixes: ["/products/lamp", "/categories"] };

/**
 * List the checks every `ContentDeliveryNetwork` must pass, for any test runner:
 *
 *     for (const { name, run } of cdnContract(createHarness)) it(name, run);
 *
 * @param createHarness Builds a fresh adapter and what stands for its CDN.
 * @returns The cases, each failing with an assertion error.
 */
export function cdnContract(createHarness: () => CdnHarness | Promise<CdnHarness>): ContractCase[] {
  const contract = contractOf(createHarness);
  const failure = async ({ cdn }: CdnHarness): Promise<CdnError> => {
    const error = await cdn.purge("all").then(
      () => assert.fail("a purge that failed must throw"),
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof CdnError, "it must throw a CdnError");
    return error;
  };
  return [
    contract("forgets the pages it is given, and everything under a prefix", async (harness) => {
      await harness.cdn.purge(PAGES);
      for (const path of ["/", "/fr", "/products/lamp", "/products/lamp/reviews"]) {
        assert.ok(harness.hasForgotten(path), `${path} is still there`);
      }
    }),

    contract("forgets the whole store", async (harness) => {
      await harness.cdn.purge("all");
      for (const path of ["/", "/fr/produits/lampe", "/fr/article/a/b/c"]) {
        assert.ok(harness.hasForgotten(path), `${path} is still there`);
      }
    }),

    contract("forgets more pages than one request can name", async (harness) => {
      const prefixes = Array.from({ length: 1_500 }, (_, index) => `/products/item-${index}`);
      await harness.cdn.purge({ paths: [], prefixes });
      for (const path of [prefixes[0]!, prefixes[700]!, prefixes[1_499]!]) {
        assert.ok(harness.hasForgotten(path), `${path} is still there`);
      }
    }),

    contract("accepts to forget nothing", async ({ cdn }) => {
      await cdn.purge({ paths: [], prefixes: [] });
    }),

    contract("says when trying again can help", async (harness) => {
      for (const how of ["busy", "silent"] as const) {
        harness.fail(how);
        assert.equal((await failure(harness)).isTemporary, true, how);
      }
      harness.fail("refused");
      assert.equal((await failure(harness)).isTemporary, false, "a refusal is for good");
    }),

    contract("keeps its secrets out of what is logged", async (harness) => {
      for (const how of ["busy", "refused", "silent"] as const) {
        harness.fail(how);
        const { message } = await failure(harness);
        for (const secret of harness.secrets) assert.ok(!message.includes(secret), "a secret");
      }
    }),
  ];
}

/**
 * Check the `visitors.json` of a CDN module, which the configuration of the server is made of.
 *
 * @param visitors What the file holds.
 * @throws If a network cannot be one, or is so large that it holds more than a CDN.
 */
export function checkVisitors({ header, networks }: CdnVisitors): void {
  if (header !== undefined) assert.match(header, /^[A-Za-z][A-Za-z0-9-]*$/, "not a header");
  assert.ok(networks.length > 0, "it names no network");
  for (const network of networks) {
    const [address = "", bits = ""] = network.split("/");
    const version = isIP(address);
    assert.ok(version > 0 && /^\d{1,3}$/.test(bits), `${network} is not a network`);
    const [least, most] = version === 4 ? [8, 32] : [16, 128];
    assert.ok(Number(bits) >= least && Number(bits) <= most, `${network} is too large or wrong`);
  }
}

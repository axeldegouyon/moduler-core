import { keepValid } from "../export";

const variant = { sku: "MUG", title: "Mug", weightG: 300, prices: { eur: 20 } };
const product = (handle: string, over: object = {}) => ({
  handle,
  title: handle,
  variants: [{ ...variant, sku: handle.toUpperCase(), ...over }],
});

describe("keepValid", () => {
  it("leaves out what an import would refuse, and what needs it, and says why", () => {
    const leftOut: string[] = [];
    const file = keepValid(
      {
        products: [
          product("mug"),
          product("cup", { prices: {} }),
          product("bowl", { sku: "" }),
          product("set", { components: [{ sku: "CUP", quantity: 2 }] }),
        ],
        customers: [{ email: "not an email" }, { email: "ada@example.com" }],
        pages: [{ texts: {} }],
      },
      leftOut,
    );
    expect(file.products.map(({ handle }) => handle)).toEqual(["mug"]);
    expect(file.customers.map(({ email }) => email)).toEqual(["ada@example.com"]);
    expect(leftOut).toEqual([
      expect.stringMatching(/^Left out of products: cup \(variants\.0\.prices .*currency/),
      expect.stringMatching(/^Left out of products: bowl \(variants\.0\.sku /),
      expect.stringMatching(/^Left out of pages: a page without a text/),
      expect.stringMatching(/^Left out of customers: not an email/),
      expect.stringMatching(/^Left out of products: set .*CUP is not a simple variant/),
    ]);
  });

  it("changes nothing in what is valid", () => {
    const leftOut: string[] = [];
    expect(keepValid({ products: [product("mug")] }, leftOut).products).toHaveLength(1);
    expect(leftOut).toEqual([]);
  });
});

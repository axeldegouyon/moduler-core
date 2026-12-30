import reviewsModule from "@moduler/module-reviews";
import shop from "@moduler/module-reviews/shop";
import { readContext } from "@moduler/storefront/server";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import ProductReviews from "../../packages/module-reviews/src/shop/slots/product.after.js";
import Photos from "../../packages/module-reviews/src/shop/slots/product.story.js";
import Rating from "../../packages/module-reviews/src/shop/slots/product.summary.js";
import { ReviewForm } from "../../packages/module-reviews/src/shop/review-form.js";
import { IMAGE, product } from "../contracts/index.js";
import { openShop } from "./open.js";

const { show, storefront } = openShop({ definition: reviewsModule, shop });
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);

const REVIEW = {
  ...{ id: "rev_1", rating: 5, title: "Lovely", body: "The light is soft.", photos: [IMAGE] },
  ...{ display_name: "Ana", locale: "en", created_at: "2026-01-05T10:00:00.000Z" },
};
const PAGE = { count: 2, average: 4.5, reviews: [REVIEW] };

describe("the page of a product", () => {
  const open = async () => {
    const store = storefront({ "/store/reviews/products/prod_1": PAGE });
    const context = await readContext(store, {
      locale: "en",
      content: { texts: { en: {} } } as never,
    });
    return { context: context as never, productId: "prod_1" };
  };

  it("shows its rating once it has reviews", async () => {
    const { context } = await open();
    const summary = (rating: object) => (
      <Rating context={context} product={{ ...product, rating: rating as never }} />
    );
    await show(summary({ count: 12, average: 4.6 }));
    expect(document.body.textContent).toContain("12");
    cleanup();
    await show(summary({ count: 0, average: null }));
    expect(document.body.textContent).toBe("");
  });

  it("shows the photos and the reviews of the customers, and loads more", async () => {
    const given = await open();
    const [photos, reviews] = [await Photos(given), await ProductReviews(given)];
    const more = { ...PAGE, reviews: [{ ...REVIEW, id: "rev_2", title: "Solid", photos: [] }] };
    const calls = await show(
      <>
        {photos}
        {reviews}
      </>,
      { "GET reviews/products/prod_1": more },
    );
    expect(screen.getByText("Lovely")).toBeDefined();
    expect(document.querySelectorAll("img").length).toBeGreaterThan(1);
    await click("Show more reviews");
    expect(calls.at(-1)!.query.get("offset")).toBe("1");
    expect(screen.getByText("Solid")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Show more reviews" })).toBeNull();
  });
});

describe("the review form", () => {
  const answers = { "POST reviews/lookup": { lines: [{ id: "l1", title: "Wooden lamp" }] } };

  it("sends a rating and a text with the consent to publish them", async () => {
    const calls = await show(<ReviewForm />, answers, "abc");
    await userEvent.click(screen.getByRole("radio", { name: "4 out of 5" }));
    await type("Your review", "Good light");
    await type("Name shown with your review", "Ana");
    await userEvent.click(screen.getByRole("checkbox"));
    await click("Send my review");
    await screen.findByText(/Thank you/);
    const review = {
      ...{ line_id: "l1", rating: 4, body: "Good light", display_name: "Ana" },
      ...{ publish_consent: true, photos: [] },
    };
    expect(calls.at(-1)!.body).toMatchObject({ token: "abc", reviews: [review] });
  });

  it("explains a link that does not work", async () => {
    await show(<ReviewForm />);
    expect(screen.getByRole("alert").textContent).toMatch("expired or has already been used");
  });
});

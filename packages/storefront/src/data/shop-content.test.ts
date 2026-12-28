import type { ThemeContent } from "@moduler/config";
import { expect, it, vi } from "vitest";
import { readShopContent } from "./shop-content.js";

it("shows the words of the store, then those of the theme, then those of Moduler", async () => {
  const texts = {
    "home.title": "Lampes",
    "home.description": "",
    "articles.title": "Articles",
    "articles.description": "",
    "product.back": "Retour en {days} jours",
  };
  const content: ThemeContent<"product.back"> = {
    texts: { en: texts, fr: texts },
    pictures: ["home.hero"],
  };
  const hero = { url: "/a.webp", width: 2, height: 1, alt: { fr: "Une lampe" } };
  const call = vi.fn(async () => ({
    texts: { "home.title": "Nos lampes" },
    pictures: { "home.hero": hero },
  }));
  const { t, pictures } = await readShopContent({ call: call as never }, "fr-BE", content);
  expect(t("home.title")).toBe("Nos lampes");
  expect(t("product.back", { days: 14 })).toBe("Retour en 14 jours");
  expect(t("common.close")).toBe("Fermer");
  expect(pictures["home.hero"]).toEqual({ ...hero, alt: "Une lampe" });
  expect(call).toHaveBeenCalledWith("/store/moduler/shop", {
    query: { locale: "fr-BE" },
    cacheTags: ["pages"],
  });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Store } from "../testing/fixtures.js";
import { LocaleSwitcher } from "./forms.js";

afterEach(() => document.head.replaceChildren());

/** @param pathname What Next says: not the same in the browser and on the server. */
function show(pathname: string, locale: string) {
  window.history.replaceState(null, "", pathname);
  const { unmount } = render(
    <Store locale={locale}>
      <LocaleSwitcher />
    </Store>,
  );
  const links = screen.getAllByRole("link") as HTMLAnchorElement[];
  // The page stays where it is.
  for (const link of links) link.addEventListener("click", (event) => event.preventDefault());
  return { links, targets: () => links.map((link) => link.getAttribute("href")), unmount };
}

describe("the links to the other languages", () => {
  it("are the same on the server and in the browser", () => {
    const server = show("/en/categories/lamps", "en");
    const expected = ["/categories/lamps", "/fr/categories/lamps", "/fr-BE/categories/lamps"];
    expect(server.targets()).toEqual(expected);
    server.unmount();
    expect(show("/categories/lamps", "en").targets()).toEqual(expected);
  });

  it("lead to the address that the page has there, and remember the choice", () => {
    const link = document.createElement("link");
    link.rel = "alternate";
    link.hreflang = "fr";
    link.href = "https://shop.test/fr/produits/lampe";
    document.head.append(link);
    const { links } = show("/products/lamp", "en");
    fireEvent.click(links[1]!);
    expect(links[1]!.pathname).toBe("/fr/produits/lampe");
    expect(document.cookie).toContain("moduler_locale=fr");
    fireEvent.click(links[2]!);
    expect(links[2]!.pathname).toBe("/fr-BE/produits/lamp");
  });
});

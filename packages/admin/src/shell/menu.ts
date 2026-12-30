import type { AdminTextKey } from "../i18n";
import {
  BadgePercent,
  FileText,
  type LucideIcon,
  Package,
  Settings,
  ShoppingCart,
  Users,
} from "lucide-react";
import type { MenuSectionName, ModuleMenuPage } from "../entry";
import { installedModules } from "../modules";

/** A page of the menu. */
export interface MenuPage {
  to: string;
  /** The name of its text, here or in a module. */
  label: string;
  /** The part of the API that it reads: whoever may not read it does not see the page. */
  area: string;
}

/** A page of the menu with those that go with it. */
export interface MenuSection {
  /** Its name for the modules that add a page to it. */
  name?: MenuSectionName;
  label: string;
  icon: LucideIcon;
  pages: readonly MenuPage[];
}

const page = (to: string, label: AdminTextKey, area = to.split("/").at(-1)!): MenuPage => ({
  ...{ to, label, area },
});

/** The menu, in the order of the days of a store: its orders first, its settings last. */
const MENU: readonly MenuSection[] = [
  {
    ...{ name: "orders", label: "menu.orders", icon: ShoppingCart },
    pages: [
      page("/orders", "menu.allOrders"),
      page("/disputes", "menu.disputes"),
      page("/invoices", "menu.invoices"),
    ],
  },
  {
    ...{ name: "products", label: "menu.products", icon: Package },
    pages: [page("/products", "menu.allProducts"), page("/categories", "menu.categories")],
  },
  {
    ...{ name: "customers", label: "menu.customers", icon: Users },
    pages: [page("/customers", "menu.allCustomers")],
  },
  {
    ...{ name: "offers", label: "menu.offers", icon: BadgePercent },
    pages: [page("/sales", "menu.sales")],
  },
  {
    ...{ name: "content", label: "menu.content", icon: FileText },
    pages: [
      page("/content/pages", "menu.pages"),
      page("/content/shop", "menu.shop"),
      page("/content/emails", "menu.emails"),
      page("/content/media", "menu.media"),
    ],
  },
  {
    ...{ name: "configuration", label: "menu.configuration", icon: Settings },
    pages: [
      page("/configuration/store", "menu.settings", "settings"),
      page("/configuration/setup", "menu.setup"),
      page("/configuration/modules", "menu.modules"),
      page("/configuration/accounts", "menu.accounts"),
      page("/configuration/webhooks", "menu.webhooks"),
      page("/configuration/logs", "menu.logs"),
    ],
  },
];

/** @param folder A module. @param page One of its pages. @returns It in the menu. */
function modulePage(
  folder: string,
  { label, page = "", area }: Omit<ModuleMenuPage, "section">,
): MenuPage {
  const under = (name: string) => (name ? `${folder}/${name}` : folder);
  return { to: `/${under(page)}`, label, area: under(area ?? "") };
}

/** @param features The modules that are turned on. @returns The menu, with their pages. */
export function menuWith(features: readonly string[]): MenuSection[] {
  const sections = MENU.map((section) => ({ ...section, pages: [...section.pages] }));
  for (const { folder, entry } of installedModules()) {
    if (!features.includes(folder)) continue;
    for (const { section, ...added } of entry.menu ?? []) {
      const own = modulePage(folder, added);
      const known = sections.find((one) =>
        typeof section === "string" ? one.name === section : one.label === section.label,
      );
      if (known) known.pages.push(own);
      // What a module adds comes before the configuration, which ends the menu.
      else if (typeof section !== "string") sections.splice(-1, 0, { ...section, pages: [own] });
    }
  }
  return sections;
}

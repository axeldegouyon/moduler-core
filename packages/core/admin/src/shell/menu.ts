import type { AdminTextKey } from "@moduler/languages/admin";
import {
  BadgePercent,
  ChartColumn,
  FileText,
  type LucideIcon,
  Megaphone,
  Package,
  Settings,
  ShoppingCart,
  Users,
} from "lucide-react";

/** A page of the menu. */
export interface MenuPage {
  to: string;
  label: AdminTextKey;
  /** The part of the API that it reads: whoever may not read it does not see the page. */
  area: string;
}

/** A page of the menu with those that go with it. */
export interface MenuSection {
  label: AdminTextKey;
  icon: LucideIcon;
  pages: readonly MenuPage[];
}

const page = (to: string, label: AdminTextKey, area = to.split("/").at(-1)!): MenuPage => ({
  ...{ to, label, area },
});

/** The menu, in the order of the days of a store: its orders first, its settings last. */
export const MENU: readonly MenuSection[] = [
  {
    ...{ label: "menu.orders", icon: ShoppingCart },
    pages: [
      page("/orders", "menu.allOrders"),
      page("/to-ship", "menu.toShip", "supplier-orders"),
      page("/disputes", "menu.disputes"),
      page("/invoices", "menu.invoices"),
    ],
  },
  {
    ...{ label: "menu.products", icon: Package },
    pages: [
      page("/products", "menu.allProducts"),
      page("/categories", "menu.categories"),
      page("/stock", "menu.stock"),
    ],
  },
  {
    ...{ label: "menu.customers", icon: Users },
    pages: [
      page("/customers", "menu.allCustomers"),
      page("/subscriptions", "menu.subscriptions"),
      page("/reviews", "menu.reviews"),
    ],
  },
  {
    ...{ label: "menu.offers", icon: BadgePercent },
    pages: [page("/promotions", "menu.promotions"), page("/sales", "menu.sales")],
  },
  {
    ...{ label: "menu.content", icon: FileText },
    pages: [
      page("/content/pages", "menu.pages"),
      page("/content/shop", "menu.shop"),
      page("/content/emails", "menu.emails"),
      page("/content/media", "menu.media"),
    ],
  },
  {
    ...{ label: "menu.affiliates", icon: Megaphone },
    pages: [page("/affiliates", "menu.affiliates")],
  },
  {
    ...{ label: "menu.results", icon: ChartColumn },
    pages: [page("/results", "menu.economics", "pnl")],
  },
  {
    ...{ label: "menu.configuration", icon: Settings },
    pages: [
      page("/configuration/store", "menu.settings", "settings"),
      page("/configuration/setup", "menu.setup"),
      page("/configuration/delivery", "menu.delivery", "suppliers"),
      page("/configuration/modules", "menu.modules"),
      page("/configuration/accounts", "menu.accounts"),
      page("/configuration/webhooks", "menu.webhooks"),
      page("/configuration/logs", "menu.logs"),
    ],
  },
];

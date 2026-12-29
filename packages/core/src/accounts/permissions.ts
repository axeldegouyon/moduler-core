import type { OperatorRole } from "./operators.js";

type Access = "read" | "write";
/** What each role may do in an area. A role that is not named may do nothing there. */
type Rule = Partial<Record<OperatorRole, Access>>;

const customerCare: Rule = { OWNER: "write", MANAGER: "write", SUPPORT: "write" };
/** Managers work there, and support reads what a screen about an order shows. */
const shared: Rule = { OWNER: "write", MANAGER: "write", SUPPORT: "read" };
const management: Rule = { OWNER: "write", MANAGER: "write" };
/** What other screens need to know of the settings of the store. */
const reference: Rule = { OWNER: "read", MANAGER: "read", SUPPORT: "read" };

/** @param rule A rule. @param names The areas it is for. @returns One entry per area. */
const areas = (rule: Rule, ...names: string[]) => names.map((name) => [name, rule] as const);

/**
 * The areas of the admin, by the first part of their path. One that is missing here is for owners
 * only, so that a new one opens nothing by itself.
 */
const AREAS: ReadonlyMap<string, Rule> = new Map([
  ...areas(customerCare, "customers", "notices", "orders", "search", "subscriptions"),
  ...areas(customerCare, "supplier-orders"),
  ...areas(shared, "categories", "disputes", "invoices", "products", "promotions", "sales"),
  ...areas(shared, "stock"),
  ...areas(
    management,
    "ad-spend",
    "affiliates",
    "claims",
    "commissions",
    "economics",
    "emails",
    "media",
    "pages",
    "payouts",
    "pnl",
    "reviews",
    "shop",
    // What it sells and what it holds. The accounts, `suppliers`, are for owners.
    "supplier",
    "vat",
  ),
  ...areas(reference, "store"),
]);

/** Everyone reads and corrects their own name. */
const OWN_PROFILE = "/admin/accounts/me";

/**
 * Tell whether a role gives access to a request.
 *
 * @param role The role; null for someone who has none yet.
 * @param method The HTTP method.
 * @param path The path, without its query.
 * @returns Whether it does.
 */
export function isAllowed(role: OperatorRole | null, method: string, path: string): boolean {
  if (path === OWN_PROFILE) return true;
  if (!role) return false;
  const rule = AREAS.get(path.split("/")[2] ?? "");
  const access = rule ? rule[role] : role === "OWNER" ? "write" : undefined;
  const isRead = method === "GET" || method === "HEAD";
  return access === "write" || (access === "read" && isRead);
}

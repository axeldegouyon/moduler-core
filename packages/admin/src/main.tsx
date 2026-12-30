import { type ComponentType, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, Outlet, type RouteObject } from "react-router";
import { RouterProvider } from "react-router/dom";
import { ChoosePassword } from "./account/choose-password";
import { SessionProvider } from "./account/session";
import { NotFoundPage, ProblemPage } from "./shell/problem-pages";
import { Shell } from "./shell/shell";
import { ModulePage } from "./shell/module-page";
import { installModules } from "./modules";
import { LanguageProvider, QuestionProvider, ToastProvider } from "./ui";
import modules from "virtual:moduler-modules";

/**
 * Load a page only when somebody opens it.
 *
 * @param path Its address.
 * @param load Loads its file.
 * @param name What the file exports.
 * @returns The route.
 */
function page<Name extends string>(
  path: string,
  load: () => Promise<Record<Name, ComponentType>>,
  name: Name,
): RouteObject {
  return { path, lazy: async () => ({ Component: (await load())[name] }) };
}

const pages: RouteObject[] = [
  { index: true, element: <Navigate to="/orders" replace /> },
  page("account", () => import("./account/account-page"), "AccountPage"),
  page("orders", () => import("./orders/orders-page"), "OrdersPage"),
  page("orders/:id", () => import("./orders/order-page"), "OrderPage"),
  page("disputes", () => import("./orders/disputes-page"), "DisputesPage"),
  page("invoices", () => import("./orders/invoices-page"), "InvoicesPage"),
  page("products", () => import("./catalog/products-page"), "ProductsPage"),
  page("products/:id", () => import("./catalog/product-page"), "ProductPage"),
  page("categories", () => import("./catalog/categories-page"), "CategoriesPage"),
  page("customers", () => import("./customers/customers-page"), "CustomersPage"),
  page("customers/:id", () => import("./customers/customer-page"), "CustomerPage"),
  page("sales", () => import("./offers/sales-page"), "SalesPage"),
  page("sales/:id", () => import("./offers/sale-page"), "SalePage"),
  page("content/pages", () => import("./content/pages-page"), "PagesPage"),
  page("content/pages/:id", () => import("./content/page-editor"), "PageEditorPage"),
  page("content/shop", () => import("./content/shop-editor"), "ShopPage"),
  page("content/emails", () => import("./content/emails-page"), "EmailsPage"),
  page("content/emails/:template", () => import("./content/email-editor"), "EmailPage"),
  page("content/media", () => import("./content/media-page"), "MediaPage"),
  page("configuration/store", () => import("./configuration/settings-page"), "SettingsPage"),
  page("configuration/setup", () => import("./configuration/setup-page"), "SetupPage"),
  page("configuration/modules", () => import("./configuration/modules-page"), "ModulesPage"),
  page("configuration/accounts", () => import("./configuration/accounts-page"), "AccountsPage"),
  page("configuration/webhooks", () => import("./configuration/webhooks-page"), "WebhooksPage"),
  page("configuration/logs", () => import("./configuration/logs-page"), "LogsPage"),
];

/** The pages of the modules, each one under the folder of its module. */
const ownPages: RouteObject[] = modules.map(({ folder, entry: { pages: own = {} } }) => ({
  path: folder,
  element: <ModulePage folder={folder} />,
  children: Object.entries(own).map(([path, load]) => ({
    ...(path ? { path } : { index: true as const }),
    lazy: async () => ({ Component: (await load()).default }),
  })),
}));
installModules(modules);

/** What every page is inside of: the windows and the messages work before and after the sign-in. */
function Root() {
  return (
    <LanguageProvider>
      <ToastProvider>
        <QuestionProvider>
          <Suspense>
            <Outlet />
          </Suspense>
        </QuestionProvider>
      </ToastProvider>
    </LanguageProvider>
  );
}

/** What only those who signed in see. */
function Inside() {
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  );
}

const router = createBrowserRouter(
  [
    {
      element: <Root />,
      // Nothing shows while the first page loads: it takes an instant.
      hydrateFallbackElement: <></>,
      children: [
        { path: "reset-password", element: <ChoosePassword /> },
        { path: "invite", element: <ChoosePassword isInvite /> },
        {
          element: <Inside />,
          // A page that breaks leaves the menu in its place.
          children: [
            {
              errorElement: <ProblemPage />,
              children: [...pages, ...ownPages, { path: "*", element: <NotFoundPage /> }],
            },
          ],
        },
      ],
    },
  ],
  { basename: "/app" },
);

createRoot(document.getElementById("admin")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);

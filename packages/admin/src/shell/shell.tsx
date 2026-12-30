import { CircleUser, ExternalLink, Menu as MenuIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { StoreProvider, useSession, useStore } from "../account/session";
import { menuWith, type MenuPage } from "./menu";
import { Notices } from "./notices";
import { Search } from "./search";
import { Badge, Button, cx, Drawer, Ready, textKey, useText } from "../ui";

/** @param page A page. @param path Where the operator is. @returns Whether they are on it. */
const isAt = ({ to }: MenuPage, path: string) => path === to || path.startsWith(`${to}/`);

/** The menu, with only what the operator may read. */
function Menu() {
  const { t } = useText();
  const { mayRead } = useSession();
  const { features } = useStore();
  const { pathname } = useLocation();
  const link = "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 hover:bg-hover";
  return (
    <nav aria-label={t("menu.label")}>
      <ul className="flex flex-col gap-0.5">
        {menuWith(features).map(({ label, icon: Icon, pages }) => {
          const known = pages.filter(({ area }) => mayRead(area));
          const [first] = known;
          if (!first) return null;
          const isOpen = known.some((page) => isAt(page, pathname));
          return (
            <li key={label}>
              <Link to={first.to} className={cx(link, "font-medium")}>
                <Icon size={16} aria-hidden className="text-subtle" />
                {t(textKey(label))}
              </Link>
              {isOpen && known.length > 1 && (
                <ul className="mt-0.5 mb-1 flex flex-col gap-0.5">
                  {known.map((page) => (
                    <li key={page.to}>
                      <NavLink
                        to={page.to}
                        className={({ isActive }) =>
                          cx(link, "pl-9", isActive ? "bg-hover font-medium" : "text-subtle")
                        }
                      >
                        {t(textKey(page.label))}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The menu on the side, what is above every page, and the page. */
export function Shell() {
  const { t } = useText();
  const { store, operator, mayRead } = useSession();
  const { pathname } = useLocation();
  const [isMenuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <StoreProvider>
      {(loaded) => (
        <div className="lg:grid lg:min-h-screen lg:grid-cols-[15rem_1fr]">
          <a
            href="#page"
            className="bg-surface sr-only z-50 rounded-md border p-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
          >
            {t("menu.skip")}
          </a>
          <aside className="bg-surface hidden border-r p-3 lg:block">
            <div className="sticky top-3 flex flex-col gap-3">
              <p className="truncate px-2.5 py-1.5 text-base font-semibold">{store.name}</p>
              {loaded.data && <Menu />}
            </div>
          </aside>
          <div className="min-w-0">
            <header className="bg-surface sticky top-0 z-30 flex items-center gap-2 border-b px-4 py-2">
              <div className="lg:hidden">
                <Drawer
                  isOpen={isMenuOpen}
                  onOpenChange={setMenuOpen}
                  title={store.name}
                  trigger={
                    <Button variant="transparent" aria-label={t("menu.label")}>
                      <MenuIcon size={18} aria-hidden />
                    </Button>
                  }
                >
                  <div className="p-3">{loaded.data && <Menu />}</div>
                </Drawer>
              </div>
              {loaded.data && <Search />}
              <div className="ml-auto flex items-center gap-1">
                {loaded.data?.is_checkout_disabled && mayRead("settings") && (
                  <Link to="/configuration/store">
                    <Badge tone="orange">{t("menu.noCheckout")}</Badge>
                  </Link>
                )}
                {loaded.data && (
                  <Button variant="transparent" asChild>
                    <a
                      href={loaded.data.store_url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t("menu.viewStore")}
                    >
                      <ExternalLink size={16} aria-hidden />
                      <span className="hidden sm:inline">{t("menu.viewStore")}</span>
                    </a>
                  </Button>
                )}
                <Notices />
                <Button variant="transparent" asChild>
                  <Link to="/account" aria-label={t("account.title")}>
                    <CircleUser size={18} aria-hidden />
                    <span className="hidden max-w-40 truncate sm:inline">{operator.name}</span>
                  </Link>
                </Button>
              </div>
            </header>
            <main id="page" className="p-4 sm:p-6">
              {/* Every page may rely on what is known of the store. */}
              <Ready of={loaded}>{() => <Outlet />}</Ready>
            </main>
          </div>
        </div>
      )}
    </StoreProvider>
  );
}

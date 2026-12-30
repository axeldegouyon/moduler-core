import { hasFeature } from "@moduler/contracts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ComponentType, JSXElementConstructor, ReactNode } from "react";
import { pageMetadata } from "../seo/seo.js";
import type { ModulePageAbout, ModulePageProps } from "../shop.js";
import type { ThemeContext } from "./contract.js";

/** The file of a page. */
export interface ModulePageFile {
  page: ModulePageAbout;
  default: JSXElementConstructor<never>;
}

/** What Next gives to a page. */
export interface RouteProps {
  params: Promise<Record<string, string>>;
}

/** The page of a module, as the build found it. */
export interface ModuleRoute {
  /** The folder of the module. */
  folder: string;
  /** Its address as the code writes it, such as `/r/[handle]`. */
  path: string;
  /** What the module shows; left out when every theme replaces it. */
  own?: ModulePageFile;
  /** What the themes show in its place, by name. */
  themes?: Readonly<Record<string, ModulePageFile>>;
}

/** How the application reads what a page needs. */
export interface PageLoaders {
  loadContext: (props: { params: Promise<{ locale: string }> }) => Promise<ThemeContext<string>>;
  /** @returns The name of the theme that draws the store now. */
  readThemeName: () => Promise<string>;
}

/**
 * Make the page of a module. It does not exist while the module is off.
 *
 * @param loaders How the application reads what it needs.
 * @param route The page, as the build found it.
 * @returns What the file of the route exports.
 */
export function modulePage(
  loaders: PageLoaders,
  route: ModuleRoute,
): {
  Page: (props: RouteProps) => Promise<ReactNode>;
  generateMetadata: (props: RouteProps) => Promise<Metadata>;
} {
  const load = async (props: RouteProps) => {
    const context = await loaders.loadContext(props as { params: Promise<{ locale: string }> });
    if (!hasFeature(context.config, route.folder)) notFound();
    const file = route.themes?.[await loaders.readThemeName()] ?? route.own;
    if (!file) notFound();
    return { context, file, params: await props.params };
  };
  return {
    Page: async (props) => {
      const { context, file, params } = await load(props);
      const Page = file.default as ComponentType<ModulePageProps<string>>;
      return <Page context={context} params={params} />;
    },
    generateMetadata: async (props) => {
      const { context, file, params } = await load(props);
      const { title, isPrivate } = file.page;
      const { config, locale, t } = context;
      const path = route.path.replace(/\[(\w+)\]/g, (_, name: string) => params[name] ?? "");
      return pageMetadata(config, { ...{ locale, path, isPrivate }, title: t(title) });
    },
  };
}

import { Outlet } from "react-router";
import { useStore } from "../account/session";
import { NotFoundPage } from "./problem-pages";

/** The pages of a module, while it is on. */
export function ModulePage({ folder }: { folder: string }) {
  const { features } = useStore();
  return features.includes(folder) ? <Outlet /> : <NotFoundPage />;
}

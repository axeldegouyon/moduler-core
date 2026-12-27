import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

let shown: { root: Root; container: HTMLElement } | undefined;

/**
 * Show a part of a theme in the page.
 *
 * @param children What to show.
 * @returns The element that holds it.
 */
export async function render(children: ReactNode): Promise<HTMLElement> {
  // React only accepts `act` where this says that a test runs.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await clear();
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  shown = { root, container };
  await act(async () => root.render(children));
  return container;
}

/** Empty the page. */
export async function clear(): Promise<void> {
  if (!shown) return;
  const { root, container } = shown;
  shown = undefined;
  await act(async () => root.unmount());
  container.remove();
}

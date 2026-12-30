import type { ComponentType, ReactNode } from "react";
import type { PageSlots } from "../shop.js";
import type { ThemeContext } from "../theme/contract.js";
import type { SlotPart } from "./slots.js";

/** Shows what the modules have for a place of a page. */
export type PageSlot = <Name extends keyof PageSlots>(
  props: { name: Name } & PageSlots[Name],
) => ReactNode;

/**
 * Make the component that a theme puts where it leaves a place to the modules.
 *
 * @param parts What the modules show, in the order of their folders.
 * @param isOn Tells whether a module is turned on.
 * @param contextOf Gives what each part receives.
 * @returns The component.
 */
export function pageSlot(
  parts: readonly SlotPart[],
  isOn: (folder: string) => boolean,
  contextOf: () => ThemeContext,
): PageSlot {
  return function Slot({ name, ...given }) {
    return parts
      .filter((part) => part.name === name && isOn(part.folder))
      .map(({ folder, Component }) => {
        const Part = Component as ComponentType<object>;
        return <Part key={folder} context={contextOf()} {...given} />;
      });
  };
}

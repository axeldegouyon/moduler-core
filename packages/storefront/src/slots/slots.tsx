"use client";

import {
  type ComponentType,
  createContext,
  type JSXElementConstructor,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";
import { useStore } from "../client/store.js";
import type { ScreenSlots } from "../shop.js";

/** What a module shows in a place, as the build found it. */
export interface SlotPart {
  /** The place. */
  name: string;
  /** The module. */
  folder: string;
  Component: JSXElementConstructor<never>;
}

const PartsContext = createContext<readonly SlotPart[]>([]);

/** Gives to the screens what the modules show in them. The build writes who uses it. */
export function SlotProvider(props: { parts: readonly SlotPart[]; children: ReactNode }) {
  return (
    <PartsContext.Provider value={props.parts}>
      {props.children}
      <Slot name="background" />
    </PartsContext.Provider>
  );
}

/** What the modules that are turned on show in a place of a screen. */
export function Slot<Name extends keyof ScreenSlots>(props: { name: Name } & ScreenSlots[Name]) {
  const { name, ...given } = props;
  const { config } = useStore();
  return useContext(PartsContext)
    .filter((part) => part.name === name && Object.hasOwn(config.features, part.folder))
    .map(({ folder, Component }) => {
      const Part = Component as ComponentType<object>;
      return <Part key={folder} {...given} />;
    });
}

/** What a module does between the click of a customer and the payment. */
export interface BeforePayment {
  /** Whether the card is kept for later charges: only a payment that can do it is then offered. */
  needsCard?: boolean;
  /** @returns Why the payment cannot start, as the customer reads it; null when it can. */
  run: () => Promise<string | null>;
}

/** Collects what the modules do before a payment. */
export interface PaymentSteps {
  /** @param id Who does it. @param step What it does; null when it no longer does. */
  set: (id: string, step: BeforePayment | null) => void;
}

const StepsContext = createContext<PaymentSteps | null>(null);
/** The checkout, around the place `checkout.payment`. */
export const PaymentStepsProvider = StepsContext.Provider;

/**
 * Do something before each payment of the cart, from the place `checkout.payment`.
 *
 * @param step What to do. Its last version counts.
 * @throws {Error} Outside the checkout.
 */
export function useBeforePayment(step: BeforePayment): void {
  const steps = useContext(StepsContext);
  if (!steps) throw new Error("useBeforePayment only works in the slot checkout.payment");
  const id = useId();
  const latest = useRef(step);
  useEffect(() => void (latest.current = step));
  const { needsCard } = step;
  useEffect(() => {
    steps.set(id, { needsCard, run: () => latest.current.run() });
    return () => steps.set(id, null);
  }, [steps, id, needsCard]);
}

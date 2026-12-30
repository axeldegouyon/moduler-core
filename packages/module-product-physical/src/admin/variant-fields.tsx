import { type AdminSlots, Input, Labelled, ModuleValue } from "@moduler/sdk/admin";
import { useState } from "react";
import physicalModule from "../index.ts";
import { useText } from "./text.ts";

/** @param text What was typed. @returns The number; null when nothing was. */
const numberOf = (text: string) => (text.trim() === "" ? null : Number(text));

/** How many units of a variant are on the shelf, and what one weighs. */
export default function VariantFields({ product, variant, isBundle }: AdminSlots["variant"]) {
  const { t } = useText();
  const known = (variant?.modules[physicalModule.name] ?? { stock: 0 }) as {
    weightG?: number;
    stock?: number | null;
  };
  const [stock, setStock] = useState(String(known.stock ?? ""));
  const [weight, setWeight] = useState(String(known.weightG ?? ""));
  if (product.kind !== physicalModule.name) return null;
  // The parts of a bundle say how many are left, and what it weighs.
  if (isBundle) return <ModuleValue name={physicalModule.name} value={{ weightG: null }} />;
  const number = { type: "number", step: 1 } as const;
  return (
    <>
      <Labelled label={t("stock.onHand")} hint={t("variant.stockHint")}>
        {(id) => (
          <Input
            {...number}
            id={id}
            min={0}
            value={stock}
            onChange={({ target }) => setStock(target.value)}
          />
        )}
      </Labelled>
      <Labelled label={t("variant.weight")} hint={t("variant.weightHint")}>
        {(id) => (
          <Input
            {...number}
            id={id}
            min={1}
            value={weight}
            onChange={({ target }) => setWeight(target.value)}
          />
        )}
      </Labelled>
      <ModuleValue
        name={physicalModule.name}
        value={{ stock: numberOf(stock), weightG: numberOf(weight) }}
      />
    </>
  );
}

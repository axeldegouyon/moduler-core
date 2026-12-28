import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { getRuntime } from "../runtime";

/** Give an address to what visitors can now open, and forget those of what is gone. */
export default async function onAddressChanged({
  event,
  container,
}: SubscriberArgs<{ id: string }>): Promise<void> {
  const { addresses } = await getRuntime(container);
  const [entity, change] = event.name.split(".");
  const kind = entity === "product" ? "PRODUCT" : "CATEGORY";
  if (change === "deleted") await addresses.forget(kind, [event.data.id]);
  else await addresses.complete(kind, [event.data.id]);
}

export const config: SubscriberConfig = {
  event: ["product", "product-category"].flatMap((entity) =>
    ["created", "updated", "deleted"].map((change) => `${entity}.${change}`),
  ),
};

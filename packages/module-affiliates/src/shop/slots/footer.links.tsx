import type { PageSlotProps } from "@moduler/storefront/shop";
import Link from "next/link";
import type { OwnText } from "../store.ts";

/** The way to the page of the affiliates. */
export default function AffiliatesLink({ context }: PageSlotProps<"footer.links", OwnText>) {
  return (
    <li>
      <Link href={context.href("/affiliates")}>{context.t("affiliate.footer")}</Link>
    </li>
  );
}

import { useText as useAdminText } from "@moduler/sdk/admin";
import type { ADMIN } from "../i18n/index.ts";

/** @returns What writes the texts of the admin and those of the module. */
export const useText = () => useAdminText<keyof (typeof ADMIN)["en"]>();
/** Writes one of them. */
export type Write = ReturnType<typeof useText>["t"];

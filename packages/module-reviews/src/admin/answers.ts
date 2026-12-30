import type { Of, Titled } from "@moduler/sdk/admin";
import type { Reviews } from "../reviews.ts";

/** What the routes of the admin answer. */
export type ReviewList = { reviews: Titled<Of<Reviews["list"]>["reviews"]>; count: number };

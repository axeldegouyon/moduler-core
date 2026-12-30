import { defineScript } from "@moduler/sdk";

/** Deletes the reviews, their invitations and the settings of the module. */
export default defineScript(({ data }) => data.remove());

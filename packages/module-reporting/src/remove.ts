import { defineScript } from "@moduler/sdk";

/** Deletes the advertising costs, the notes and the settings of the module. */
export default defineScript(({ data }) => data.remove());

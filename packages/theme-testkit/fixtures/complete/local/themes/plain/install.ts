import { defineScript } from "@modulerjs/config";

/** Shows this theme, when the store does not have the one it shows. */
export default defineScript(({ data }) => data.add());

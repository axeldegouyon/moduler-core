import { defineModule, z } from "@moduler/contracts";

/** An analytics tool that asks for the consent of the visitors, and sends nothing outside. */
export default defineModule({
  family: "analytics",
  name: "recorder",
  title: "Recorder",
  settings: z.strictObject({}),
  purposes: () => ["ANALYTICS"],
  forBrowser: () => ({}),
});

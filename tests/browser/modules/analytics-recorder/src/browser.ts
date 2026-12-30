import type { TrackerFactory } from "@moduler/contracts/browser";

/** Loads nothing: the tests only read what the store itself records. */
const recorder: TrackerFactory = () => [
  { purposes: ["analytics"], start: () => undefined, track: () => undefined },
];

export default recorder;

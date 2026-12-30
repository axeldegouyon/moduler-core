"use client";

import type { Tracker, TrackerFactory } from "@moduler/contracts/browser";
import { useEffect } from "react";
import { type ModuleLoader, useStore } from "../client/store.js";
import type { PublicConfig } from "../data/public-config.js";
import { BackendTracker } from "./backend.js";
import { startTrackers } from "./track.js";

/** Loads the measuring tools of the store, each one started only once the visitor allows it. */
export function TrackingScripts() {
  const { config, loadModule } = useStore();
  useEffect(
    () => void createTrackers(config, loadModule).then(startTrackers),
    [config, loadModule],
  );
  return null;
}

/** @param config The public config. @param load Loads a module. @returns The trackers in use. */
async function createTrackers(config: PublicConfig, load: ModuleLoader): Promise<Tracker[]> {
  const chosen = await Promise.all(
    config.trackers.map(async ({ folder, settings }) => {
      try {
        const create = (await load(folder)).default as TrackerFactory;
        return create(settings as never);
      } catch (error) {
        // Without statistics the store still sells, so the page goes on.
        console.error(`The module "${folder}" did not load`, error);
        return [];
      }
    }),
  );
  const { serverPurposes } = config;
  return [
    ...chosen.flat(),
    ...(serverPurposes.length > 0 ? [new BackendTracker(serverPurposes)] : []),
  ];
}

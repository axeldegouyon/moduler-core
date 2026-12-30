import "vitest";

declare module "vitest" {
  export interface ProvidedContext {
    /** The themes to check: the name of each one, and its folder. */
    themes: { name: string; folder: string }[];
  }
}

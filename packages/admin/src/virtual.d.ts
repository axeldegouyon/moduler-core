/** Written by `build.ts`: the modules that are in `local/modules/`. */
declare module "virtual:moduler-modules" {
  const modules: readonly import("./modules").InstalledEntry[];
  export default modules;
}

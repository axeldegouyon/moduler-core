/**
 * What every module and every theme is written with. It runs anywhere: the server, a browser, a
 * build. What these files do not export can change without the modules.
 */
export {
  type AdminAccess,
  defineModule,
  type DnsRecord,
  hasFeature,
  type ModuleDefinition,
  type ModuleEvent,
  type ModuleFamily,
  type ModuleNeed,
  type Origins,
  type PageLabels,
  type ProductKindAbout,
  type StoreAround,
} from "@moduler/contracts";
export { defineScript, type PackageScript, type ScriptContext } from "@moduler/contracts";
export {
  countryCodeSchema,
  currencyCodeSchema,
  describeFields,
  type FieldType,
  imagePath,
  localeSchema,
  nonEmptyText,
  type SchemaField,
} from "@moduler/contracts";
export {
  type ConsentPurpose,
  eventFields,
  type EventName,
  type EventProperties,
  FULFILMENT_STAGES,
  type FulfilmentStage,
  subjectIdSchema,
} from "@moduler/contracts";
export { type RegionSetup, type StoreConfig, storeUrl } from "@moduler/contracts";
export { countryIn, countryOf, marketOf, publicPath, regionOf } from "@moduler/contracts";
export { decimalsOf, type Money, roundMoney, roundTo } from "@moduler/contracts";
export {
  type ByLanguage,
  directionOf,
  languageOf,
  PLACEHOLDER,
  type PluralText,
  type Text,
  type TextsLike,
  textsFor,
  type TextValues,
  type Translate,
  translator,
} from "@moduler/contracts";
/** The library of the schemas of the modules, so that a store does not need its own copy. */
export { z } from "@moduler/contracts";

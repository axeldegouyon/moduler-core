import { Module } from "@medusajs/framework/utils";
import CatalogTextsModuleService from "./service";

export const CATALOG_TEXTS_MODULE = "catalogTexts";

export default Module(CATALOG_TEXTS_MODULE, { service: CatalogTextsModuleService });

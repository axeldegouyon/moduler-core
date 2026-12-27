import { Module } from "@medusajs/framework/utils";
import ShopModuleService from "./service";

export const SHOP_MODULE = "shopContent";

export default Module(SHOP_MODULE, { service: ShopModuleService });

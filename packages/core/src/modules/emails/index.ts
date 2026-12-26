import { Module } from "@medusajs/framework/utils";
import EmailsModuleService from "./service";

export const EMAILS_MODULE = "emailTexts";

export default Module(EMAILS_MODULE, { service: EmailsModuleService });

/**
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/ecustpt.json
 */
import type { ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "ecustpt",
  name: "ECUSTPT",
  aka: ["花梨月下"],
  description: "华东理工大学PT站，逢考必过",
  tags: ["教育网", "影视", "综合"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://pt.ecust.pp.ua/"],
  legacyUrls: ["https://public.ecustpt.eu.org/", "https://ecustpt.eu.org/"],

  isDead: true,
};

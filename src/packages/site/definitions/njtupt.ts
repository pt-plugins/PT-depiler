/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/njtupt.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/njtupt.json
 */
import type { ISiteMetadata } from "../types";
import {
  CategoryInclbookmarked,
  CategoryIncldead,
  CategorySpstate,
  SchemaMetadata,
  xiaomloveDefaultUserLevelRequirements,
} from "../schemas/NexusPHP";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  lang: "zh-CN",
  id: "njtupt",
  name: "浦园",
  tags: ["综合", "影视", "音乐", "游戏"],
  collaborator: ["koal"],
  type: "private",
  schema: "NexusPHP",

  urls: ["https://njtupt.top/"],
  favicon: "./_default_nexusphp.png",

  category: [CategoryIncldead, CategorySpstate, CategoryInclbookmarked],

  levelRequirements: [...xiaomloveDefaultUserLevelRequirements],
};

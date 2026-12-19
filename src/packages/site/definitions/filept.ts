/**
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/filept.com/config.json
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "filept",
  name: "Filept",
  description: "The Ultimate File Sharing Experience",
  collaborator: ["koal"],
  tags: ["影视", "综合"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://www.filept.com/"],

  favicon: "./_default_nexusphp.png",

  // refs: https://github.com/pt-plugins/PT-Plugin-Plus/commit/7c9be82dc112cdc93525c2d46296b9454a4a7b1a
  isDead: true,
};

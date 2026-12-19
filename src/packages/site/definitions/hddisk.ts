import type { ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "hddisk",
  name: "HDDisk",
  aka: ["HDD"],
  tags: ["影视", "综合"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://hddisk.org/"],

  favicon: "./_default_nexusphp.png", // 实在找不到favicon了

  // refs: https://github.com/pt-plugins/PT-Plugin-Plus/commit/db87ee0843f474d31edb84bbe92f82dafb3236ad
  isDead: true,
};

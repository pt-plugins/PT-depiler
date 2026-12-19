import type { ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-TW",
  id: "stspt",
  name: "STSPT",
  tags: ["综合"],
  collaborator: ["middle2021"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://www.sts.tw/"],

  favicon: "./_default_nexusphp.png", // 实在找不到favicon了

  // refs: https://github.com/pt-plugins/PT-Plugin-Plus/commit/3d984c939484c571448745c6141051f6dbd6639e
  isDead: true,
};

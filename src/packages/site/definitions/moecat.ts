import type { ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "moecat",
  name: "MoeCat",
  description: "让我成为你的双眼，把那世界万千，描绘在你面前。",
  tags: ["动漫", "电影", "电视剧"],
  collaborator: ["haig233"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://moecat.best/"],

  // refs: https://github.com/pt-plugins/PT-Plugin-Plus/commit/2c9591371523ad237f5c6f34335cb118738ea9ba
  isDead: true,
};

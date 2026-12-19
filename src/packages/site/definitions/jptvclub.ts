/**
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/jptv.club/config.json
 */
import type { ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "ja-JP",
  id: "jptvclub",
  name: "JPTVClub",
  description: "JPTV.club 是一个专注于日本电视剧、电影和 FANRES（粉丝录像）资源的私有高清种子社区库",
  tags: ["影视", "剧集", "动漫"],

  type: "private",
  schema: "Unit3D",

  urls: ["https://jptv.club/"],
  favicon: "./_default_unit3d.ico",

  isDead: true,
};

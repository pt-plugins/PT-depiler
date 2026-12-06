/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/ptying.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/yinghua.json
 */
import type { ISiteMetadata } from "../types";
import {
  //  CategoryInclbookmarked,
  //  CategoryIncldead,
  //  CategorySpstate,
  //  SchemaMetadata,
  xiaomloveDefaultUserLevelRequirements,
} from "../schemas/NexusPHP";
//import { userInfoWithInvitesInUserDetailsPage } from "./kunlun.ts";

export const siteMetadata: ISiteMetadata = {
  //...SchemaMetadata,

  version: 1,
  id: "yinguskg",
  name: "樱花",
  aka: ["YingUSKG", "ying.us.kg", "Ying"],
  description: "YingUSKG PT站点",
  tags: ["综合", "影视"],
  timezoneOffset: "+0800",
  // 2026-12-06 复活后补真实图标（public/icons/site/yinguskg.png，48×48），不再用 NP 架构默认图

  type: "private",
  schema: "NexusPHP",

  // 2026-12-06 复活并迁移主域（issue #1780「樱花已复活，并使用新域名」）：
  // 旧域 pt.ying.us.kg 已 ENOTFOUND；新域 https://pt.yinghuapt.top/ 实测 200，
  // 标题「樱花🌸 :: 登录 - Powered by NexusPHP」，架构仍为 NexusPHP。
  // 历史记录：2026-09-20 曾由 savept.icu 记为死亡，故撤销 isDead。
  urls: ["https://pt.yinghuapt.top/"],

  legacyUrls: ["https://pt.ying.us.kg/"],

  /**
  category: [
    {
      name: "分类",
      key: "cat",
      options: [
        { name: "电影", value: 401 },
        { name: "电视剧", value: 402 },
        { name: "综艺", value: 403 },
        { name: "动漫", value: 404 },
        { name: "纪录片", value: 405 },
        { name: "体育", value: 406 },
        { name: "MV", value: 407 },
        { name: "音轨", value: 408 },
        { name: "软件", value: 409 },
        { name: "游戏", value: 410 },
        { name: "其他", value: 411 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "视频类",
      key: "medium",
      options: [
        { name: "UHD Blu-ray", value: 11 },
        { name: "Blu-ray", value: 1 },
        { name: "Remux", value: 3 },
        { name: "WEB-DL", value: 10 },
        { name: "Encode", value: 6 },
        { name: "HDTV", value: 5 },
        { name: "MiniBD", value: 4 },
        { name: "HD DVD", value: 7 },
        { name: "DVD", value: 8 },
        { name: "Other", value: 12 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "分辨率",
      key: "standard",
      options: [
        { name: "4320P/8K/FUHD", value: 7 },
        { name: "2160P/4K/UHD", value: 8 },
        { name: "1080p/1080i/FHD", value: 1 },
        { name: "720p/720i/HD", value: 6 },
        { name: "360p/360i/SD", value: 5 },
        { name: "Other", value: 9 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "音频类",
      key: "audiocodec",
      options: [
        { name: "DTS-HD MA", value: 1 },
        { name: "TrueHD Atmos", value: 2 },
        { name: "DTS-HD", value: 3 },
        { name: "TrueHD", value: 4 },
        { name: "DTS", value: 5 },
        { name: "AC-3", value: 6 },
        { name: "AAC", value: 7 },
        { name: "FLAC", value: 8 },
        { name: "APE", value: 9 },
        { name: "Other", value: 10 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "制作组",
      key: "team",
      options: [
        { name: "HDS", value: 1 },
        { name: "CHD", value: 2 },
        { name: "MySiLU", value: 3 },
        { name: "WiKi", value: 4 },
        { name: "CMCT", value: 5 },
        { name: "FRDS", value: 6 },
        { name: "Other", value: 7 },
      ],
      cross: { mode: "append" },
    },
    CategoryIncldead,
    CategorySpstate,
    CategoryInclbookmarked,
  ],

  search: {
    ...SchemaMetadata.search,
    advanceKeywordParams: {
      imdb: false, // 暂不支持IMDB搜索
    },
  },

  userInfo: userInfoWithInvitesInUserDetailsPage,

   */

  levelRequirements: [...xiaomloveDefaultUserLevelRequirements],
};

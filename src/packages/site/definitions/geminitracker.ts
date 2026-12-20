/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/g3minitr4ck3r-api.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/gemini_tracker.json
 */
import { type ISiteMetadata } from "../types";
import { CategoryFree, SchemaMetadata } from "../schemas/Unit3D.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "fr-FR",

  id: "geminitracker",
  name: "G3MINI TR4CK3R",
  aka: ["G3MINI", "GeminiTracker", "GT"],
  description: "G3MINI TR4CK3R is a French Private Torrent Tracker for MOVIES / TV / GENERAL.",
  tags: ["影视", "综合"],

  type: "private",
  schema: "Unit3D",

  urls: ["https://gemini-tracker.org/"],

  // 分类 id 取自 Jackett g3minitr4ck3r-api.yml / 站内分类列表
  category: [
    {
      name: "类别",
      key: "categoryIds",
      options: [
        { name: "Films", value: 1 },
        { name: "Séries", value: 2 },
        { name: "Films Documentaires", value: 13 },
        { name: "Series Documentaires", value: 14 },
        { name: "Films Animation", value: 7 },
        { name: "Series Animations", value: 6 },
        { name: "Émission TV", value: 15 },
        { name: "Musique", value: 20 },
        { name: "Sports", value: 10 },
        { name: "Jeux", value: 3 },
        { name: "Livres", value: 12 },
        { name: "Logiciels", value: 17 },
        { name: "Formations", value: 18 },
        { name: "Impression 3D", value: 19 },
      ],
      cross: { mode: "brackets" },
    },
    CategoryFree,
  ],

  search: {
    ...SchemaMetadata.search,
    selectors: {
      ...SchemaMetadata.search.selectors!,
      rows: {
        // 站点新版 Unit3D 列表使用 data-table 样式（参考 PDS gemini_tracker.json）
        ...SchemaMetadata.search.selectors!.rows,
        selector: "table.data-table > tbody > tr",
      },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Newbie",
      privilege: "10 下载槽；可上传种子；可发送邀请",
    },
    {
      id: 2,
      name: "Leech",
      privilege: "1 下载槽；可上传种子；可发送邀请",
    },
    {
      id: 3,
      name: "Geminien",
      privilege: "10 下载槽；可上传种子；可发送邀请",
    },
    {
      id: 4,
      name: "PowerUser",
      nameAka: ["Power User"],
      interval: "P1M",
      uploaded: "1TiB",
      ratio: 0.75,
      privilege: "无限下载槽；可上传种子；可发送邀请",
    },
    {
      id: 5,
      name: "SuperUser",
      nameAka: ["Super User"],
      interval: "P2M",
      uploaded: "5TiB",
      ratio: 1,
      privilege: "无限下载槽；可上传种子；可发送邀请",
    },
    {
      id: 6,
      name: "ExtremeUser",
      nameAka: ["Extreme User"],
      interval: "P3M",
      uploaded: "20TiB",
      ratio: 1,
      privilege: "无限下载槽；可上传种子；可发送邀请",
    },
    {
      id: 7,
      name: "InsaneUser",
      nameAka: ["Insane User"],
      interval: "P6M",
      uploaded: "50TiB",
      ratio: 1,
      privilege: "无限下载槽；可上传种子；可发送邀请",
    },
    {
      id: 8,
      name: "Veteran",
      interval: "P1Y",
      uploaded: "100TiB",
      ratio: 1.5,
      privilege: "无限下载槽；可上传种子；可发送邀请；Freeleech",
    },
    {
      id: 9,
      name: "Seeder",
      interval: "P1M",
      ratio: 1,
      averageSeedingTime: "P1M",
      seedingSize: "5TiB",
      privilege: "无限下载槽；可上传种子；可发送邀请",
    },
    {
      id: 10,
      name: "Archivist",
      interval: "P6M",
      ratio: 1,
      averageSeedingTime: "P2M",
      seedingSize: "10TiB",
      privilege: "无限下载槽；可上传种子；可发送邀请；Freeleech；免疫 H&R；可绕过种子审核",
    },
  ],
};

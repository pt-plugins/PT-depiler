/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/cdfile.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/cdfile.json
 */
import { type ISiteMetadata } from "../types";
import {
  CategoryInclbookmarked,
  CategoryIncldead,
  CategorySpstate,
  SchemaMetadata,
  xiaomloveDefaultUserLevelRequirements,
} from "../schemas/NexusPHP";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 2,
  lang: "zh-CN",
  id: "cdfile",
  name: "CD File",
  tags: ["原盘", "影视", "音乐"],
  description: "专注于Blu-Ray、DVD、CD等高品质光盘镜像资源，致力于打造光盘档案室",
  collaborator: ["koal"],
  type: "private",
  schema: "NexusPHP",

  urls: ["https://pt.cdfile.org/"],

  // dead at 2026-03-08 ( from savept.icu
  // 站点首页公告「CD File PT站 我们已经关闭停止运营，后续不再开放」
  isDead: true,

  category: [
    {
      name: "分类",
      key: "cat",
      options: [
        { name: "Movies/电影", value: 401 },
        { name: "Music Videos/MV", value: 406 },
        { name: "TV Series/电视剧", value: 402 },
        { name: "Music/音轨", value: 408 },
        { name: "Animations/动漫", value: 405 },
        { name: "TV Shows/综艺", value: 403 },
        { name: "Sports/体育", value: 407 },
        { name: "Documentaries/纪录片", value: 404 },
        { name: "Others/其他", value: 409 },
      ],
      cross: { mode: "append" },
    },
    CategoryIncldead,
    CategorySpstate,
    CategoryInclbookmarked,
  ],

  levelRequirements: [...xiaomloveDefaultUserLevelRequirements],
};

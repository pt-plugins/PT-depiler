/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/kelu.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/kelu.json
 */
import type { ISiteMetadata } from "../types";
import { SchemaMetadata } from "../schemas/NexusPHP";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  lang: "zh-CN",

  id: "kelu",
  name: "Kelu",
  tags: ["成人"],
  timezoneOffset: "+0800",

  type: "private",
  schema: "NexusPHP",

  collaborator: ["haowenwu"],

  // 2026-12-15（#1825）：旧域已成为停放页，新域实测为 Kelu NexusPHP 登录页；旧域移入 legacyUrls
  urls: ["uggcf://bhe.xryh.biu/"],
  legacyUrls: ["uggcf://bhe.xryh.bar/"],

  levelRequirements: [
    {
      id: 1,
      name: "魔法助手",
      interval: "P4W",
      downloaded: "50GB",
      ratio: 1.05,
      seedingBonus: 10000,
      privilege: "首次升级至此等级的用户将获得1个邀请名额",
    },
    {
      id: 2,
      name: "准魔法师",
      interval: "P8W",
      downloaded: "120GB",
      ratio: 1.55,
      seedingBonus: 80000,
    },
    {
      id: 3,
      name: "魔法师",
      interval: "P15W",
      downloaded: "300GB",
      ratio: 1.95,
      seedingBonus: 150000,
      privilege: "首次升级至此等级的用户将获得2个邀请名额",
    },
    {
      id: 4,
      name: "大魔法师",
      interval: "P25W",
      downloaded: "500GB",
      ratio: 2.55,
      seedingBonus: 250000,
    },
    {
      id: 5,
      name: "圣域魔导师",
      interval: "P80W",
      downloaded: "1.5TB",
      ratio: 4.05,
      seedingBonus: 800000,
      privilege: "首次升级至此等级的用户将获得5个邀请名额",
    },
    {
      id: 6,
      name: "神域魔导师",
      interval: "P100W",
      downloaded: "3TB",
      ratio: 4.55,
      seedingBonus: 1000000,
      privilege: "首次升级至此等级的用户将获得10个邀请名额",
    },
  ],
};

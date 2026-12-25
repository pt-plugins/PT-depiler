/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/capybarabr.yml
 */
import { type ISiteMetadata } from "../types";
import { SchemaMetadata, userInfoTrans } from "../schemas/Unit3D.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  lang: "pt-BR",
  id: "capybarabr",
  name: "CapybaraBR",
  aka: ["CBR"],
  description: "CapybaraBR is a Brazilian Private Torrent Tracker for General Releases.",
  tags: ["巴西"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "Unit3D",

  urls: ["uggcf://pnclonenoe.pbz/"],

  userInfo: {
    ...SchemaMetadata.userInfo,
    selectors: {
      ...SchemaMetadata.userInfo.selectors!,
      joinTime: {
        selector: ["span.profile__registration time", "time.profile__registration"],
        attr: "datetime",
        filters: [{ name: "parseTime" }],
      },
      seedingSize: {
        ...SchemaMetadata.userInfo.selectors!.seedingSize,
        selector: [
          // 追加葡萄牙语标签，同时继承 Unit3D 已有的英文/中文标签
          ...["Tamanho em seeding", ...userInfoTrans.seedingSize].map((x) => `dt:contains('${x}') + dd`),
          ...["Tamanho em seeding", ...userInfoTrans.seedingSize].map((x) => `td:contains('${x}') + td`),
        ],
      },
    },
  },

  levelRequirements: [
    { id: 1, name: "Lesma", privilege: "0下载槽 上传种子" },
    { id: 2, name: "Morcego", privilege: "不免疫不活跃清理；不能发送邀请" },
    {
      id: 3,
      name: "Capivarinha",
      ratio: 1,
      privilege: "5下载槽 上传种子",
    },
    {
      id: 4,
      name: "Arara",
      uploaded: "1TiB",
      ratio: 1,
      interval: "P1M",
      averageSeedingTime: "P3D",
      privilege: "25下载槽 上传种子 发送邀请",
    },
    {
      id: 5,
      name: "Mico-Leão",
      uploaded: "5TiB",
      ratio: 1,
      interval: "P3M",
      averageSeedingTime: "P1W",
      privilege: "25下载槽 上传种子 发送邀请",
    },
    {
      id: 6,
      name: "Onça",
      uploaded: "25TiB",
      ratio: 1,
      interval: "P6M",
      averageSeedingTime: "P2W6D",
      privilege: "25下载槽 上传种子 发送邀请",
    },
    {
      id: 7,
      name: "Tatu",
      uploaded: "50TiB",
      ratio: 1,
      interval: "P9M",
      averageSeedingTime: "P30D",
      privilege: "25下载槽 上传种子 发送邀请",
    },
    {
      id: 8,
      name: "Caramelo",
      uploaded: "70TiB",
      ratio: 1,
      interval: "P12M",
      averageSeedingTime: "P60D",
      privilege: "30下载槽 上传种子 发送邀请",
    },
    {
      id: 9,
      name: "Lobo-Guara",
      uploaded: "100TiB",
      ratio: 1,
      interval: "P1Y6M",
      averageSeedingTime: "P90D",
      privilege: "30下载槽 上传种子 发送邀请 双倍计算上传量",
    },
    {
      id: 10,
      name: "Capivara Master",
      uploaded: "200TiB",
      ratio: 1,
      interval: "P2Y",
      averageSeedingTime: "P180D",
      privilege: "50下载槽 上传种子 发送邀请 双倍计算上传量",
    },
    {
      id: 11,
      name: "Tartaruga",
      groupType: "user",
      ratio: 1,
      interval: "P3M",
      seedingSize: "20TiB",
      privilege: "不限下载槽 上传种子 发送邀请 不计算下载量 双倍计算上传量",
    },
  ],
};

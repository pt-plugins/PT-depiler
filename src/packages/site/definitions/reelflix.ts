/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/reelflix-api.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/reelflix.json
 */
import type { ISiteMetadata } from "../types";
import { CategoryFree, SchemaMetadata } from "../schemas/Unit3D.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  lang: "en-US",
  id: "reelflix",
  name: "ReelFliX",
  aka: ["RFX", "RF", "LegacyHD", "HD4FREE"],
  description: "Keep it Reel",
  tags: ["电影"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "Unit3D",

  urls: ["uggcf://errysyvk.pp/", "uggcf://errysyvk.klm/"],

  category: [
    {
      name: "规格",
      key: "typeIds",
      options: [
        { name: "Full Disc", value: 43 },
        { name: "Remux", value: 40 },
        { name: "Encode", value: 41 },
        { name: "WEB-DL", value: 42 },
        { name: "WEBRip", value: 45 },
        { name: "HDTV", value: 35 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "分辨率",
      key: "resolutionIds",
      options: [
        { name: "4320p", value: 1 },
        { name: "2160p", value: 2 },
        { name: "1080p", value: 3 },
        { name: "1080i", value: 4 },
        { name: "720p", value: 5 },
        { name: "576p", value: 6 },
        { name: "576i", value: 7 },
        { name: "480p", value: 8 },
        { name: "480i", value: 9 },
        { name: "Other", value: 10 },
      ],
      cross: { mode: "brackets" },
    },
    CategoryFree,
  ],

  levelRequirements: [
    {
      id: 0,
      name: "Leech",
    },
    {
      id: 1,
      name: "User",
      ratio: 0.8,
      uploaded: "50GiB",
      privilege: "1下载槽",
    },
    {
      id: 2,
      name: "Member",
      interval: "P5D",
      ratio: 0.9,
      uploaded: "100GiB",
      averageSeedingTime: "P1D",
      privilege: "5下载槽",
    },
    {
      id: 3,
      name: "Pro",
      interval: "P2W",
      ratio: 1,
      uploaded: "500GiB",
      averageSeedingTime: "P5D",
      privilege: "上传种子 10下载槽 求种",
    },
    {
      id: 4,
      name: "Expert",
      interval: "P1M",
      ratio: 1.1,
      uploaded: "1TiB",
      averageSeedingTime: "P15D",
      privilege: "上传种子 无限下载槽 求种 自动通过候选",
    },
    {
      id: 5,
      name: "Elite",
      interval: "P3M",
      ratio: 1.2,
      uploaded: "2.5TiB",
      averageSeedingTime: "P1M",
      privilege: "上传种子 无限下载槽 发送邀请 自动通过候选 邀请论坛",
    },
    {
      id: 6,
      name: "Distributor",
      interval: "P6M",
      ratio: 1.25,
      uploaded: "5TiB",
      seedingSize: "1TiB",
      averageSeedingTime: "P45D",
      privilege: "上传种子 无限下载槽 发送邀请 自动通过候选 邀请论坛 所有种子可退款",
    },
    {
      id: 7,
      name: "Curator",
      interval: "P1Y",
      ratio: 1.5,
      uploaded: "10TiB",
      seedingSize: "2.5TiB",
      averageSeedingTime: "P3M",
      privilege: "上传种子 无限下载槽 发送邀请 自动通过候选 邀请论坛 全站25%免费",
    },
    {
      id: 8,
      name: "Archivist",
      interval: "P2Y",
      ratio: 1.75,
      uploaded: "25TiB",
      seedingSize: "5TiB",
      averageSeedingTime: "P6M",
      privilege: "上传种子 无限下载槽 发送邀请 自动通过候选 邀请论坛 全站50%免费",
    },
  ],
};

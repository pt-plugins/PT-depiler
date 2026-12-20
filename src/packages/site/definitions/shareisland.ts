/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/shareisland-api.yml
 */
import { type ISiteMetadata } from "../types";
import { SchemaMetadata } from "../schemas/Unit3D.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  lang: "it-IT",
  id: "shareisland",
  name: "ShareIsland",
  aka: ["SI"],
  description: "ShareIsland is an Italian Private Torrent Tracker for Movies / Music / General Releases.",
  tags: ["影视", "综合"],
  timezoneOffset: "+0000",
  collaborator: ["haowenwu"],

  type: "private",
  schema: "Unit3D",

  urls: ["uggcf://funervfynaq.bet/"],

  levelRequirements: [
    {
      id: 1,
      name: "User",
      ratio: 0.4,
      privilege: "4下载槽；可上传种子；可发起/满足 UPLOAD 请求",
    },
    {
      id: 2,
      name: "Navigatore",
      uploaded: "150GiB",
      ratio: 0.4,
      interval: "P1M",
      privilege: "8下载槽；可上传种子；可发起/满足 UPLOAD 请求；可只读访问论坛私有 Tracker 区",
    },
    {
      id: 3,
      name: "Corsaro",
      uploaded: "500GiB",
      ratio: 0.4,
      interval: "P2M",
      averageSeedingTime: "P1W",
      seedingSize: "250GiB",
      privilege:
        "16下载槽；可上传种子；可发送邀请；可发起/满足 UPLOAD 请求；可访问论坛私有 Tracker 区；可访问论坛官方邀请区",
    },
    {
      id: 4,
      name: "Contrabbandiere",
      uploaded: "1TiB",
      ratio: 0.4,
      interval: "P3M",
      averageSeedingTime: "P2W",
      seedingSize: "500GiB",
      privilege:
        "24下载槽；可上传种子；可发送邀请；可发起/满足 UPLOAD 请求；可访问论坛私有 Tracker 区；可访问论坛官方邀请区",
    },
    {
      id: 5,
      name: "Filibustiere",
      uploaded: "2TiB",
      ratio: 0.6,
      interval: "P6M",
      averageSeedingTime: "P1M",
      seedingSize: "1TiB",
      uploads: 1,
      privilege:
        "无限下载槽；可上传种子；可发送邀请；可发起/满足 UPLOAD 请求；可访问论坛私有 Tracker 区；可访问论坛官方邀请区",
    },
    {
      id: 6,
      name: "Nostromo",
      uploaded: "5TiB",
      ratio: 0.8,
      interval: "P9M",
      averageSeedingTime: "P3M",
      seedingSize: "2TiB",
      uploads: 5,
      privilege:
        "无限下载槽；可上传种子；可发送邀请；可发起/满足 UPLOAD 请求；可访问论坛私有 Tracker 区；可访问论坛官方邀请区；Global Freeleech",
    },
    {
      id: 7,
      name: "Lupo di Mare",
      uploaded: "10TiB",
      ratio: 1,
      interval: "P1Y",
      averageSeedingTime: "P6M",
      seedingSize: "3TiB",
      uploads: 15,
      privilege:
        "无限下载槽；可上传种子；可发送邀请；可发起/满足 UPLOAD 请求；可访问论坛私有 Tracker 区；可访问论坛官方邀请区；Global Freeleech；免疫 H&R",
    },
  ],
};

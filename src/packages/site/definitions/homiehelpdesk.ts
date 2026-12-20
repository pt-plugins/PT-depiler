/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/hhd-api.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/homiehelpdesk.json
 */
import { type ISiteMetadata } from "../types";
import { CategoryFree, SchemaMetadata } from "../schemas/Unit3D.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "homiehelpdesk",
  name: "HomieHelpdesk",
  aka: ["HHD"],
  description:
    "HomieHelpdesk（HHD）是一个私有站点，提供电影/剧集/动漫/音乐/游戏/软件/书籍资源。支持 Unit3D 官方 JSON API（api/torrents/filter）。",
  tags: ["影视", "综合"],

  type: "private",
  schema: "Unit3D",

  urls: ["uggcf://ubzvrurycqrfx.arg/"],

  category: [
    {
      name: "类别",
      key: "categoryIds",
      options: [
        { name: "Movies", value: 1 },
        { name: "TV", value: 2 },
        { name: "Anime", value: 3 },
        { name: "Music", value: 4 },
        { name: "Games", value: 5 },
        { name: "Apps", value: 6 },
        { name: "Books", value: 7 },
        { name: "Audiobook", value: 8 },
        { name: "Manga", value: 9 },
        { name: "XXX", value: 10 },
        { name: "Comics", value: 11 },
        { name: "Magazine", value: 12 },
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
        // 站点新版 Unit3D 列表使用 data-table 样式（参考 PDS homiehelpdesk.json）
        ...SchemaMetadata.search.selectors!.rows,
        selector: "table.data-table > tbody > tr",
      },
    },
  },

  levelRequirements: [
    { id: 0, name: "Leech", privilege: "上传种子；0下载槽" },
    {
      id: 1,
      name: "User",
      ratio: 0.4,
      privilege: "上传种子；10下载槽",
    },
    {
      id: 2,
      name: "Homies",
      uploaded: "1TiB",
      ratio: 0.5,
      interval: "P1M",
      averageSeedingTime: "P1W",
      privilege: "上传种子；15下载槽",
    },
    {
      id: 3,
      name: "Super User",
      uploaded: "2TiB",
      ratio: 0.6,
      interval: "P1M",
      averageSeedingTime: "P2W",
      seedingSize: "1TiB",
      privilege: "上传种子；30下载槽",
    },
    {
      id: 4,
      name: "Specialist",
      uploaded: "5TiB",
      ratio: 0.8,
      interval: "P6M",
      averageSeedingTime: "P3W",
      seedingSize: "1TiB",
      uploads: 1,
      privilege: "上传种子；发送邀请；50下载槽；IPTV Access；Games Access；Invite Forum Access",
    },
    {
      id: 5,
      name: "Extreme",
      uploaded: "10TiB",
      ratio: 1,
      interval: "P8M",
      averageSeedingTime: "P1M",
      seedingSize: "10TiB",
      uploads: 5,
      privilege: "上传种子；发送邀请；50下载槽；IPTV Access；Games Access；Invite Forum Access",
    },
    {
      id: 6,
      name: "Seeder",
      uploaded: "50TiB",
      ratio: 1,
      interval: "P2M",
      averageSeedingTime: "P1M",
      seedingSize: "50TiB",
      privilege: "上传种子；发送邀请；50下载槽；IPTV Access；Games Access；Invite Forum Access",
    },
    {
      id: 7,
      name: "Insane User",
      uploaded: "20TiB",
      ratio: 1.5,
      interval: "P1Y",
      averageSeedingTime: "P2M",
      seedingSize: "20TiB",
      uploads: 10,
      privilege:
        "上传种子；发送邀请；100下载槽；Torrent moderation bypass；IPTV Access；Games Access；Invite Forum Access",
    },
    {
      id: 8,
      name: "Legend",
      uploaded: "40TiB",
      ratio: 1.5,
      interval: "P15M",
      averageSeedingTime: "P6M",
      seedingSize: "40TiB",
      uploads: 15,
      privilege:
        "上传种子；发送邀请；125下载槽；Torrent moderation bypass；IPTV Access；Games Access；Invite Forum Access",
    },
    {
      id: 9,
      name: "Veteran",
      uploaded: "100TiB",
      ratio: 2,
      interval: "P1Y",
      averageSeedingTime: "P6M",
      seedingSize: "50TiB",
      uploads: 20,
      privilege:
        "上传种子；发送邀请；150下载槽；Torrent moderation bypass；IPTV Access；Games Access；Invite Forum Access",
    },
    {
      id: 10,
      name: "Archivist",
      uploaded: "100TiB",
      ratio: 2,
      interval: "P2Y",
      averageSeedingTime: "P6M",
      seedingSize: "50TiB",
      uploads: 50,
      privilege:
        "上传种子；发送邀请；无限下载槽；Freeleech；Torrent moderation bypass；IPTV Access；Games Access；Invite Forum Access",
    },
  ],
};

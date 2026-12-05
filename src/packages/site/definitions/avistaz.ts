/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/AvistaZ.cs
 */
import { ISiteMetadata, ISearchInput, IAdvancedSearchRequestConfig, ITorrent, ITorrentTag } from "../types";
import AvistazNetwork, { SchemaMetadata, avzNetDiscountMap, IAvzNetRawTorrent } from "../schemas/AvistazNetwork.ts";

const categoryMap: Record<number, string> = {
  0: "All",
  1: "Movies",
  2: "TV",
  3: "Music",
};

const resolutionMap: Record<number, string> = {
  1: "SD",
  2: "720p",
  3: "1080p",
  6: "2160p",
  7: "1080i",
  8: "4320p",
};

const tvTypeMap: Record<number, string> = {
  1: "Single Episode",
  2: "Full Season",
  3: "Complete",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  id: "avistaz",
  name: "AvistaZ",
  aka: ["Avz"],
  description: "AvistaZ (AsiaTorrents) is a Private Torrent Tracker for ASIAN MOVIES / TV / GENERAL",
  tags: ["电影", "电视剧", "综合"],
  timezoneOffset: "+0100",

  type: "private",
  schema: "AvistazNetwork",

  urls: ["uggcf://nivfgnm.gb/"],

  collaborator: ["zdm9981"],

  category: [
    {
      name: "分类",
      key: "category",
      keyPath: "params",
      options: Object.entries(categoryMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "分辨率",
      key: "res",
      keyPath: "params",
      options: Object.entries(resolutionMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "剧集包",
      key: "tv_type",
      keyPath: "params",
      options: Object.entries(tvTypeMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "促销",
      key: "discount",
      keyPath: "params",
      options: Object.entries(avzNetDiscountMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "特殊",
      key: "special",
      options: [
        { name: "Adult Torrents", value: "adult" },
        { name: "Newbie Downloadable", value: "newbie" },
        { name: "Dying Torrents", value: "dying" },
        { name: "Dead Torrents", value: "dead" },
        { name: "Big Torrents (10GB+)", value: "big" },
        { name: "Huge Torrents (99GB+)", value: "huge" },
      ],
    },
  ],

  levelRequirements: [
    {
      id: 1,
      name: "Leech",
      privilege: "Can download 1 torrent a day. Limited to download torrents uploaded 1 week ago. Cannot upload.",
    },
    {
      id: 2,
      name: "Newbie",
      privilege: "Can download 5 torrents a day. Cannot upload. Cannot use RSS.",
    },
    {
      id: 3,
      name: "Member",
      alternative: [{ ratio: 1 }, { interval: "P1W" }],
      privilege: "Can download 100 torrents a day. Can upload. Can use RSS (must enable it in My Account settings).",
    },
    {
      id: 100,
      name: "V.I.P.",
      groupType: "vip",
      privilege: "Can download 200 torrents a day. Can upload.",
    },
    // Staff Classes
    {
      id: 200,
      name: "Uploader",
      groupType: "manager",
      privilege: "Can upload.",
    },
    {
      id: 201,
      name: "Editor",
      groupType: "manager",
      privilege: "Can upload.",
    },
    { id: 203, name: "Moderator", groupType: "manager" },
    { id: 204, name: "Admin", groupType: "manager" },
    { id: 205, name: "Super Admin", groupType: "manager" },
  ],

  userInputSettingMeta: [...SchemaMetadata.userInputSettingMeta!],

  /*
    应站点要求，本站不提供任何形式的用户信息，因此显式把 `userInfo` 置空，本站只保留搜索能力：
    · 置空后索引里的 `hasUserInfo` 为 false，「获取个人信息」开关被禁用、后台也不再抓取用户数据；
    · 搜索不受影响：仍按上方 `userInputSettingMeta` 的 username / password / pid 换取 API token；
    · 本站的 `levelRequirements` 与引擎里的 `userInfo.selectors.levelName` 均保留不动，
      日后要恢复只需删掉这一行（引擎侧的抓取开关见 ../schemas/AvistazNetwork.ts）。
    > User information will never be available in any form or API, as we respect the privacy and confidentiality of user information.
    @refs: https://github.com/pt-plugins/PT-Plugin-Plus/issues/996#issuecomment-1057856310
  */
  userInfo: undefined,
};

export interface IAvzRawTorrent extends IAvzNetRawTorrent {
  adult: boolean;
  video_quality_id: number;
  video_quality: string;
  rip_type_id: number;
  rip_type: string;
  music_type: string;
}

export default class Avistaz extends AvistazNetwork {
  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: IAvzRawTorrent,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    const extendTorrent = super.parseTorrentRowForTags(torrent, row, searchConfig);
    const tags: ITorrentTag[] = extendTorrent.tags || [];

    // 完结
    if (row.movie_tv?.tv_complete) {
      tags.push({ name: "完结" });
    }

    // 中配
    const audioArray = row.audio?.map((a: any) => a.language).filter((x: string) => x.trim() !== "") || [];
    if (audioArray.some((audio) => /Chinese|Cantonese/i.test(audio))) {
      tags.push({ name: "中配" });
    }

    // 字幕
    const subtitleArray = row.subtitle?.map((s: any) => s.language).filter((x: string) => x.trim() !== "") || [];
    if (subtitleArray.some((subtitle) => /Chinese/i.test(subtitle))) {
      tags.push({ name: "中字" });
    }
    extendTorrent.tags = tags;

    return extendTorrent;
  }
}

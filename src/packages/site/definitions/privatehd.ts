/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/PrivateHD.cs
 */
import { ISiteMetadata, ISearchInput, ITorrent, ITorrentTag } from "../types";
import AvistazNetwork, { SchemaMetadata, IAvzNetRawTorrent } from "../schemas/AvistazNetwork.ts";

const categoryMap: Record<number, string> = {
  0: "All",
  1: "Movie",
  2: "TV-Show",
};

const resolutionMap: Record<number, string> = {
  1: "720p",
  2: "1080p",
  3: "2160p",
  4: "1080i",
  5: "4320p",
};

const tvTypeMap: Record<number, string> = {
  1: "Single Episode",
  2: "Full Season",
  3: "Complete",
};

const discountMap: Record<number, string> = {
  1: "Free-Download",
  2: "Half-Download",
  3: "Double Upload",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "privatehd",
  name: "PrivateHD",
  aka: ["PHD"],
  description: "PrivateHD is a Private Torrent Tracker of AvistaZ Network",
  tags: ["电影", "高清"],
  timezoneOffset: "+0100",

  type: "private",
  schema: "AvistazNetwork",

  urls: ["uggcf://cevingruq.gb/"],
  favicon: "./privatehd.png",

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
      options: Object.entries(discountMap).map(([value, name]) => ({ name, value: Number(value) })),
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
      privilege:
        "Members who haven't seeded (shared) back what they have downloaded are demoted to Leech class (limited access to download/upload). Leech can be promoted to Member class (with limitations) at 0.8 ratio. At 1.0 ratio full access is restored.",
    },
    {
      id: 2,
      name: "Newbie",
      privilege:
        "Newly registered users. Limited to download torrents uploaded 1 week ago. Limited to download 5 torrents a day.",
    },
    {
      id: 3,
      name: "Member",
      uploaded: "5GB",
      ratio: 1,
      interval: "P1W",
      privilege:
        "Registered users with 5GB upload (seeded) and ratio above 1.0. Have full rights of membership (upload/download). Newbies are automatically promoted to member status when they have been newbies for 7 or more days and have achieved a ratio of 1.0 or higher with at least a 5GB upload/seeded.",
    },
    {
      id: 100,
      name: "V.I.P.",
      groupType: "vip",
      privilege: "Donator / Distinguished member / Retired Staff",
    },
    {
      id: 200,
      name: "Uploader",
      groupType: "manager",
      privilege:
        "Promoted by site management on the basis of the quantity and quality of their uploads. Returned to member class if they stop uploading on a regular basis.",
    },
    {
      id: 201,
      name: "Editor",
      groupType: "manager",
      privilege: "Make sure all torrents uploaded to site follow the upload rules.",
    },
    {
      id: 202,
      name: "Staff",
      groupType: "manager",
      privilege: "Site assistant; Edits/manages the torrents and users on the site.",
    },
    {
      id: 203,
      name: "Moderator",
      groupType: "manager",
      privilege: "Moderates the site.",
    },
    {
      id: 204,
      name: "Admin",
      groupType: "manager",
      privilege: "Admins.",
    },
    {
      id: 205,
      name: "Super Admin",
      groupType: "manager",
      privilege: "The boss.",
    },
  ],
};

interface IPrivateHDRawTorrent extends IAvzNetRawTorrent {
  adult: boolean;
  video_quality_id: number;
  video_quality: string;
  rip_type_id: number;
  rip_type: string;
  music_type: string;
}

export default class PrivateHD extends AvistazNetwork {
  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: IPrivateHDRawTorrent,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    const extendTorrent = super.parseTorrentRowForTags(torrent, row, searchConfig);
    const tags: ITorrentTag[] = extendTorrent.tags || [];

    if (row.movie_tv?.tv_complete) {
      tags.push({ name: "完结" });
    }

    if (row.audio?.some((a: any) => /Chinese|Cantonese/i.test(a.language))) {
      tags.push({ name: "中配" });
    }

    if (row.subtitle?.some((s: any) => /Chinese/i.test(s.language))) {
      tags.push({ name: "中字" });
    }
    extendTorrent.tags = tags;

    return extendTorrent;
  }
}

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/animecove-api.yml
 * @YataDefinitions https://github.com/Yata-Dash/Yata-Dash/blob/main/defs/trackers/animecove.json
 *
 * AnimeCove（AC）—— UNIT3D 9.2.0 架构的私有动漫 PT 站（API-only）。
 *
 * 2026-12-20 核对：
 *  - 登录页 https://animecove.moe/login 标 `Powered By UNIT3D`；未登录访问 `/api/user`、`/api/torrents/filter`、
 *    `/api/events` 返回 401 `{"message":"Unauthenticated."}`（API 路由存在）。
 *  - Jackett `animecove-api.yml`：搜索 `/api/torrents/filter`、Bearer 鉴权；分类 1=Movie / 2=TV；
 *    Yata 的 `approved_by`（Owner NeoByte，2026-12-17）注明「API only」，`scrape.disable_scraping: true`。
 *  - `/api/user` 的字段名取自 Yata 的 `api_field_map` / `api_stats_add` / `bool_fields` 与 Unit3D 9.x 基线；
 *    因无有效 API Key，未实测真实响应，`real_*`、`avg_seedtime` 等字段仍待账号复核。
 *
 * 用户等级取自 Yata `groups`：主阶梯为 Leech → User → PowerUser → SuperUser → ExtremeUser → InsaneUser → Veteran；
 * 并行的 Seeder 梯级（Seedling / Seeder / Super Seeder / Archivist）不写入 levelRequirements，避免单一线性数组把
 * 下一级算错（同 `nightbloom` 的处理）；其余 `track: "Staff allocated"` 组按 manager 记录。
 * 站规：最低分享率 0.6；Jackett 注下载后保种 3 天，Yata 另记 min_seed_days 2、90 天不活跃等（两者对做种是否算
 * 活跃口径不一致，需站内规则页确认）。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import Unit3D, { CategoryFree, type IUnit3DRawTorrent, pick, pickAttr, SchemaMetadata } from "../schemas/Unit3D.ts";
import { NoUserInputError, type ISearchInput, type ISiteMetadata, type ITorrent, type ITorrentTag } from "../types";
import { buildCategoryOptionsFromDict } from "../utils.ts";

const categoryMap: Record<number, string> = {
  1: "Movie",
  2: "TV",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "animecove",
  name: "AnimeCove",
  aka: ["AC"],
  description: "AnimeCove (AC) is a Private Torrent Tracker for ANIME",
  tags: ["动漫"],

  type: "private",
  schema: "Unit3D",

  urls: ["https://animecove.moe/"],

  userInputSettingMeta: [
    {
      name: "token",
      label: "API Key",
      hint: "在站点 My Settings → API Key 页面获取 API Key 并填入此处；搜索与用户信息均使用该 Key",
      required: true,
    },
  ],

  category: [
    {
      name: "类别",
      key: "categories",
      options: buildCategoryOptionsFromDict(categoryMap),
      cross: { mode: "brackets" }, // &categories[]=1
    },
    CategoryFree,
  ],

  search: {
    ...SchemaMetadata.search,
    keywordPath: "params.name",
    requestConfig: {
      url: "/api/torrents/filter",
      responseType: "json",
      params: {
        perPage: 100,
        sortField: "created_at",
        sortDirection: "desc",
      },
    },
    advanceKeywordParams: {
      ...SchemaMetadata.search.advanceKeywordParams,
      imdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.params?.name) {
            // UNIT3D 的 imdbId 参数使用不带 tt 前缀的数字 ID
            config.params.imdbId = String(config.params.name).replace(/^tt/i, "");
            delete config.params.name;
          }
          return config!;
        },
      },
      tvdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.params?.name) {
            config.params.tvdbId = String(config.params.name).replace(/^tt/i, "");
            delete config.params.name;
          }
          return config!;
        },
      },
    },
    skipNonLatinCharacters: true,
    selectors: {
      ...SchemaMetadata.search.selectors,
      rows: { selector: ["data.data", "data"] },
      id: { selector: ["id", "attributes.id"] },
      title: { selector: ["name", "attributes.name"] },
      url: {
        selector: ":self",
        filters: [(row: object) => `/torrents/${pickAttr(row, "id")}`],
      },
      link: { selector: ["download_link", "attributes.download_link"] },
      category: {
        selector: ":self",
        filters: [(row: object) => categoryMap[Number(pick(row, "category_id"))] ?? "Other"],
      },
      size: { selector: ["size", "attributes.size"] },
      time: {
        selector: ["created_at", "attributes.created_at"],
        // API 返回带 Z 的 ISO 8601 / UTC，先转绝对时间戳，避免 parseTimeWithZone 再次套用偏移
        filters: [(value: string | number) => (typeof value === "number" ? value : new Date(value).getTime())],
      },
      author: { selector: ["uploader", "attributes.uploader"] },
      seeders: { selector: ["seeders", "attributes.seeders"] },
      leechers: { selector: ["leechers", "attributes.leechers"] },
      completed: { selector: ["times_completed", "attributes.times_completed"] },
      comments: { text: 0 }, // 列表 API 不返回评论数
      ext_imdb: { selector: ["imdb_id", "attributes.imdb_id"], filters: [{ name: "extImdbId" }] },
      ext_tmdb: { selector: ["tmdb_id", "attributes.tmdb_id"] },
      // tags 交由 parseTorrentRowForTags 处理
    },
  },

  noLoginAssert: {
    ...SchemaMetadata.noLoginAssert,
    urlPatterns: [/doLogin|login|verify|checkpoint|returnto|twofactor/gi],
  },

  // 用户信息走 /api/user（Bearer Token），不依赖 HTML 资料页 / Cookie。
  userInfo: {
    ...SchemaMetadata.userInfo,
    process: [
      {
        requestConfig: { url: "/api/user", method: "GET", responseType: "json" },
        selectors: {
          name: { selector: "username" },
          levelName: { selector: "group" },
          joinTime: { selector: "join_date", filters: [{ name: "parseTime" }] },
          uploaded: { selector: "uploaded", filters: [{ name: "parseSize" }] },
          downloaded: { selector: "downloaded", filters: [{ name: "parseSize" }] },
          ratio: { selector: "ratio", filters: [{ name: "parseNumber" }] },
          trueUploaded: { selector: "real_uploaded", filters: [{ name: "parseSize" }] },
          trueDownloaded: { selector: "real_downloaded", filters: [{ name: "parseSize" }] },
          trueRatio: { selector: "real_ratio", filters: [{ name: "parseNumber" }] },
          bonus: { selector: "seedbonus", filters: [{ name: "parseNumber" }] },
          seeding: { selector: "seeding", filters: [{ name: "parseNumber" }] },
          leeching: { selector: "leeching", filters: [{ name: "parseNumber" }] },
          seedingSize: { selector: "seedsize", filters: [{ name: "parseSize" }] },
          seedingTime: { selector: "seedtime", filters: [{ name: "parseNumber" }] },
          averageSeedingTime: { selector: "avg_seedtime", filters: [{ name: "parseNumber" }] },
          uploads: { selector: "uploads_count", filters: [{ name: "parseNumber" }] },
          invites: { selector: "invites", filters: [{ name: "parseNumber" }] },
          hnrUnsatisfied: { selector: "hit_and_runs", filters: [{ name: "parseNumber" }] },
          messageCount: {
            selector: "unread_messages",
            filters: [
              (value: unknown): number => {
                if (typeof value === "number") return value;
                if (typeof value === "boolean") return value ? 1 : 0;
                const num = Number(value);
                return Number.isFinite(num) ? num : 0;
              },
            ],
          },
        },
      },
    ],
  },

  levelRequirements: [
    { id: 0, name: "Leech", privilege: "分享率低于 0.6 的限制状态：下载槽 0" },
    { id: 1, name: "User", ratio: 0.6, privilege: "下载槽 5；可上传种子" },
    {
      id: 2,
      name: "PowerUser",
      uploaded: "1TiB",
      ratio: 0.6,
      interval: "P1M",
      uploads: 5,
      privilege: "下载槽 8；可上传种子",
    },
    {
      id: 3,
      name: "SuperUser",
      uploaded: "5TiB",
      ratio: 0.8,
      interval: "P2M",
      uploads: 15,
      privilege: "下载槽 15；可上传种子",
    },
    {
      id: 4,
      name: "ExtremeUser",
      uploaded: "20TiB",
      ratio: 0.8,
      interval: "P3M",
      uploads: 30,
      privilege: "下载槽 25；可上传种子；可发送邀请；可绕过种子审核",
    },
    {
      id: 5,
      name: "InsaneUser",
      uploaded: "50TiB",
      ratio: 1.0,
      interval: "P6M",
      uploads: 60,
      privilege: "下载槽 50；可上传种子；可发送邀请；免费下载（Freeleech）；可绕过种子审核",
    },
    {
      id: 6,
      name: "Veteran",
      uploaded: "100TiB",
      ratio: 1.0,
      interval: "P1Y",
      uploads: 100,
      averageSeedingTime: "P6M",
      seedingSize: "20TiB",
      privilege: "下载槽无限；可上传种子；可发送邀请；免费下载（Freeleech）；免疫自动 H&R 警告；可绕过种子审核",
    },
    {
      id: 200,
      groupType: "manager",
      name: "Parked",
      privilege: "主动暂停账号（长期离开时使用）：下载槽 0；免疫自动 H&R 警告",
    },
    {
      id: 201,
      groupType: "manager",
      name: "Junior Uploader",
      privilege: "下载槽 25；可上传种子；可发送邀请；免费下载（Freeleech）；可绕过种子审核",
    },
    {
      id: 202,
      groupType: "manager",
      name: "Uploader",
      privilege: "下载槽 50；可上传种子；可发送邀请；免费下载（Freeleech）；免疫自动 H&R 警告；可绕过种子审核",
    },
    {
      id: 203,
      groupType: "manager",
      name: "Trustee",
      privilege: "下载槽 50；可上传种子；可发送邀请；免费下载（Freeleech）；免疫自动 H&R 警告；可绕过种子审核",
    },
    {
      id: 204,
      groupType: "manager",
      name: "Internal",
      privilege: "下载槽无限；可上传种子；可发送邀请；免费下载（Freeleech）；免疫自动 H&R 警告；可绕过种子审核",
    },
  ],
};

export default class AnimeCove extends Unit3D {
  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    // 仅给 API 请求附带 Bearer Token，避免把凭据带到 HTML 页面或下载跳转
    if ((axiosConfig.url ?? "").includes("/api/")) {
      const token = this.userConfig.inputSetting?.token?.trim();
      if (!token) {
        throw new NoUserInputError("API Key");
      }

      axiosConfig.headers = {
        ...axiosConfig.headers,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      };
    }

    return super.request<T>(axiosConfig, checkLogin);
  }

  /** API 的促销信息是结构化字段，Unit3D 默认的 DOM 选择器在 JSON 下取不到 */
  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: Element | Document | object,
    _searchInput: ISearchInput,
  ): Partial<ITorrent> {
    const raw = row as IUnit3DRawTorrent;
    const tags: ITorrentTag[] = [];

    const featured = pick(raw, "featured", false);
    const freeleech = String(pick(raw, "freeleech", "0%"))
      .replace("%", "")
      .trim();
    const freePercent = Math.min(100, Math.max(0, Number(freeleech)));
    const doubleUpload = pick(raw, "double_upload", false);
    const internal = pick(raw, "internal", false);

    // featured 只是精选标记，不影响计费（计费只看 freeleech / double_upload）
    if (featured) {
      tags.push({ name: "精选", color: "deep-purple" });
    }

    if (Number.isFinite(freePercent) && freePercent > 0) {
      const billPercent = 100 - freePercent;
      torrent.downloadVolumeFactor = billPercent / 100;
      if (billPercent === 0) {
        tags.push({ name: "Free", color: "blue" });
      } else {
        tags.push({
          name: `${billPercent}%`,
          color:
            billPercent === 25
              ? "purple"
              : billPercent === 50
                ? "deep-orange-darken-1"
                : billPercent === 75
                  ? "lime-darken-3"
                  : "blue",
        });
      }
    } else if (Number.isFinite(freePercent)) {
      torrent.downloadVolumeFactor = 1;
    }

    torrent.uploadVolumeFactor = doubleUpload ? 2 : 1;
    if (doubleUpload) {
      tags.push({ name: "2xUp", color: "lime" });
    }

    if (internal) {
      tags.push({ name: "Internal", color: "purple" });
    }

    torrent.tags = tags;
    return torrent;
  }
}

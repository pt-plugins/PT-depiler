/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/bitporn.yml
 * @JackettIssue https://github.com/Jackett/Jackett/issues/14816
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/bitporn.json
 *
 * 2026-12-24 站点从 UNIT3D 迁移至自研的 bpgo（Go 后端 + SvelteKit SPA 前端）：
 *  - 页面路由（`/`、`/torrents`、`/users/{name}`）均返回前端挂载壳 HTML，原 Unit3D DOM 选择器不再适用；
 *  - 站点同时提供两套 JSON 接口，鉴权相互独立：
 *    1. **API Token 兼容接口**（用户填写了选填的 `token` 时优先使用）：
 *       - 搜索：`GET /api/torrents/filter`（`Authorization: Bearer <token>`），返回带 `rsskey` 的免 Cookie 下载直链；
 *       - 用户信息：先请求 `GET /api/user`（`Authorization: Bearer <token>`）获取 9 项基础统计，
 *         若当前浏览器同时持有会话 Cookie，再并行静默补齐入站时间、做种体积、平均做种时间、时魔、邀请数等扩展字段。
 *    2. **新版原生会话接口**（未填写 `token` 时默认使用，依赖同源会话 Cookie，未登录返回 401 `{"error":"no_session"}`）：
 *       - 搜索：`GET /api/torrents?per=100&sort=created&q=...` → `{ items: [...] }`
 *       - 分类目录：`GET /api/torrents/catalog` → `{ categories, resolutions, types }`
 *       - 下载：`GET /api/torrents/{id}/download`
 *       - 用户信息：`GET /api/me`、`GET /api/profile/{name}`，并并行补取
 *         `GET /api/profile/{name}/bon/earning`（时魔）、`GET /api/invites`（邀请数）、
 *         `GET /api/notifications/unread`（未读通知）。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";
import { get } from "es-toolkit/compat";

import PrivateSite from "../schemas/AbstractPrivateSite";
import {
  EResultParseStatus,
  ETorrentStatus,
  NeedLoginError,
  NoTorrentsError,
  NoUserInputError,
  type ISearchEntryRequestConfig,
  type ISearchInput,
  type ISearchResult,
  type ISiteMetadata,
  type ITorrent,
  type ITorrentTag,
  type IUserInfo,
} from "../types";
import { buildCategoryOptionsFromDict, normalizeTorrentPromotion } from "../utils";

/** 站点分类 ID → 英文名映射（结合既有分类与 Jackett bitporn.yml，原生搜索时亦会按 /api/torrents/catalog 动态刷新） */
const CATEGORY_MAP: Record<number, string> = {
  4: "Amateur",
  5: "Anal",
  6: "Asian",
  7: "BBW",
  8: "BDSM",
  9: "Big Ass",
  10: "Big Tits",
  11: "Black",
  12: "Cartoon",
  13: "Casting",
  14: "Classic",
  15: "Collection",
  16: "Creampie",
  17: "Oral / Cumshot",
  18: "Deepthroat",
  19: "Extreme",
  20: "Fansite",
  21: "Family",
  22: "Feature",
  23: "Fetish",
  24: "Fisting",
  25: "Gangbang",
  26: "Game",
  27: "Gay / Bi",
  28: "Hair",
  29: "Hardcore",
  30: "HiddenCam",
  31: "Homemade",
  32: "Interracial",
  33: "Lesbian",
  34: "Magyar",
  35: "Masturbation",
  36: "Mature",
  37: "Milf",
  38: "Old and Young",
  39: "Parody",
  40: "Pictures",
  41: "Pissing",
  42: "POV",
  43: "Pregnant",
  44: "Public",
  45: "Shemale",
  46: "Softcore",
  47: "Squirt",
  48: "Scat",
  49: "Teen",
  50: "Threesome",
  51: "VR",
  52: "Uncategorized",
  53: "Movie",
  54: "Ai Generated",
  55: "PMV",
};

const RESOLUTION_MAP: Record<number, string> = {
  11: "Other",
  12: "SD",
  13: "1080p",
  14: "2048p (2K)",
  15: "3160p (6K)",
  16: "4320p (8K)",
  17: "720p",
  18: "2160p (4K)",
};

/** 等级 slug → 标准等级名（来自站点前端 DqRK3W7z.js） */
const RANK_SLUG_MAP: Record<string, string> = {
  user: "User",
  poweruser: "PowerUser",
  superuser: "SuperUser",
  extremeuser: "ExtremeUser",
  insaneuser: "InsaneUser",
  veteran: "Veteran",
  seeder: "Seeder",
  archivist: "Archivist",
  bitpornmaster: "BitPornMaster",
};

interface IBitPornTag {
  id: number;
  name: string;
}

interface IBitPornTorrentItem {
  id: number;
  name: string;
  cover?: string;
  category_id: number;
  resolution_id?: number;
  tags?: IBitPornTag[];
  uploader?: { username?: string } | null;
  anonymous?: boolean;
  size: number;
  created_at: string;
  seeders: number;
  leechers: number;
  completed: number;
  free_pct?: number;
  double_upload?: boolean;
  featured?: boolean;
  sticky?: boolean;
  mine?: "seeding" | "leeching" | "done" | "partial" | "";
}

interface IBitPornCatalogResponse {
  categories?: Array<{
    id: number;
    slug?: string;
    name?: string | { en?: string; hu?: string };
  }>;
}

interface IBitPornMeResponse {
  username?: string;
  avatar?: string | null;
  uploaded?: number;
  downloaded?: number;
  ratio?: number | null;
  bon?: number;
  seeding?: number;
  leeching?: number;
  rank_name?: string;
  role_name?: string;
  hnr_open?: number;
  hnr_pending?: number;
}

interface IBitPornProfileResponse {
  profile?: {
    user?: {
      id?: number;
      username?: string;
      avatar?: string | null;
      badge?: string;
    };
    rank?: string;
    roles?: Array<string | { slug?: string; name?: string }>;
    joined?: string;
    last_seen?: string | null;
    online?: boolean;
    stats?: {
      uploaded?: number;
      downloaded?: number;
      ratio?: number | null;
      real_uploaded?: number;
      real_downloaded?: number;
      real_ratio?: number | null;
      uploads?: number;
      forum_posts?: number;
      seeding?: number;
      seeding_size?: number;
      leeching?: number;
      seedtime?: number;
      avg_seedtime?: number;
      bon?: number;
      warnings?: number;
    };
  };
}

interface IBitPornCompatUserResponse {
  username?: string;
  group?: string;
  uploaded?: number | string;
  downloaded?: number | string;
  ratio?: number | string | null;
  seeding?: number | string;
  leeching?: number | string;
  seedbonus?: number | string;
  hit_and_runs?: number | string;
}

/**
 * 将带时区的 ISO 8601 / RFC 3339 时间字符串先转为绝对毫秒时间戳，
 * 避免 parseTimeWithZone 按本地时区二次叠加 timezoneOffset。
 */
const parseIsoTime = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  const text = String(value ?? "").trim();
  if (!text) {
    return undefined;
  }
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? undefined : parsed;
};

const MINE_STATUS_MAP: Record<string, { status: ETorrentStatus; progress: number }> = {
  seeding: { status: ETorrentStatus.seeding, progress: 100 },
  leeching: { status: ETorrentStatus.downloading, progress: 0 },
  done: { status: ETorrentStatus.completed, progress: 100 },
  partial: { status: ETorrentStatus.inactive, progress: 0 },
};

export const siteMetadata: ISiteMetadata = {
  id: "bitporn",
  version: 1,
  lang: "hu-HU",
  name: "BitPorn",
  aka: ["Malacka"],
  description: "BitPorn (Malacka) is a HUNGARIAN Private Torrent Tracker for 3X",
  tags: ["成人"],
  timezoneOffset: "+0000",
  collaborator: ["hyuan280"],

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["uggcf://ovgcbea.rh/"],

  userInputSettingMeta: [
    {
      name: "token",
      label: "API Token",
      hint: "选填；在站点 Settings (/me/settings) → API token 生成并填入。填写后优先使用该 Token 调用兼容接口（搜索可直接获得带 rsskey 的免 Cookie 下载链接）；留空则使用浏览器登录态 Cookie。",
      required: false,
    },
  ],

  category: [
    {
      name: "类别",
      key: "cat",
      options: buildCategoryOptionsFromDict(CATEGORY_MAP),
      cross: { mode: "comma" },
    },
    {
      name: "分辨率",
      key: "res",
      options: [
        { name: "Other", value: 11 },
        { name: "SD", value: 12 },
        { name: "720p", value: 17 },
        { name: "1080p", value: 13 },
        { name: "2048p (2K)", value: 14 },
        { name: "2160p (4K)", value: 18 },
        { name: "3160p (6K)", value: 15 },
        { name: "4320p (8K)", value: 16 },
      ],
      cross: { mode: "comma" },
    },
    {
      name: "优惠",
      key: "promo",
      options: [
        { name: "Freeleech", value: "fl" },
        { name: "Double Upload", value: "du" },
        { name: "Featured", value: "featured" },
      ],
      cross: { mode: "custom" },
      generateRequestConfig: (selectedOptions) => {
        const params: Record<string, number> = {};
        (selectedOptions as string[]).forEach((key) => {
          params[key] = 1;
        });
        return { requestConfig: { params } };
      },
    },
    {
      name: "筛选",
      key: "flags",
      options: [
        { name: "收藏", value: "bookmarked" },
        { name: "关注", value: "favorites" },
      ],
      cross: { mode: "custom" },
      generateRequestConfig: (selectedOptions) => {
        const params: Record<string, number> = {};
        (selectedOptions as string[]).forEach((key) => {
          params[key] = 1;
        });
        return { requestConfig: { params } };
      },
    },
    {
      name: "做种数",
      key: "seed",
      options: [
        { name: "存活 (1+)", value: 1 },
        { name: "5+", value: 5 },
        { name: "20+", value: 20 },
        { name: "100+", value: 100 },
      ],
    },
    {
      name: "记录",
      key: "mine",
      options: [
        { name: "Not Downloaded", value: "none" },
        { name: "Downloaded", value: "got" },
        { name: "Seeding", value: "seeding" },
        { name: "Leeching", value: "leeching" },
        { name: "Incomplete", value: "partial" },
      ],
    },
  ],

  search: {
    keywordPath: "params.q",
    requestConfig: {
      url: "/api/torrents",
      responseType: "json",
      params: {
        per: 100,
        sort: "created",
      },
    },
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      rows: { selector: "items" },
      id: { selector: "id" },
      title: { selector: "name" },
      subTitle: {
        selector: "tags",
        filters: [
          (tags: unknown) =>
            Array.isArray(tags)
              ? tags
                  .map((tag: IBitPornTag) => tag?.name?.trim())
                  .filter(Boolean)
                  .join(", ")
              : "",
        ],
      },
      cover: { selector: "cover" },
      url: { selector: "id", filters: [{ name: "prepend", args: ["/torrents/"] }] },
      link: { selector: "id", filters: [(id: number | string) => `/api/torrents/${id}/download`] },
      time: { selector: "created_at", filters: [parseIsoTime] },
      size: { selector: "size" },
      author: {
        selector: ":self",
        filters: [
          (row: IBitPornTorrentItem) => {
            const username = row?.uploader?.username?.trim();
            if (username) {
              return row.anonymous ? `${username} (Anonymous)` : username;
            }
            return row?.anonymous ? "Anonymous" : "";
          },
        ],
      },
      category: {
        selector: "category_id",
        filters: [(catId: number) => CATEGORY_MAP[Number(catId)] ?? (catId ? String(catId) : "")],
      },
      seeders: { selector: "seeders" },
      leechers: { selector: "leechers" },
      completed: { selector: "completed" },
      comments: { text: 0 },
      status: {
        selector: "mine",
        text: ETorrentStatus.unknown,
        filters: [(mine: string) => MINE_STATUS_MAP[mine]?.status ?? ETorrentStatus.unknown],
      },
      progress: {
        selector: "mine",
        text: 0,
        filters: [(mine: string) => MINE_STATUS_MAP[mine]?.progress ?? 0],
      },
      downloadVolumeFactor: {
        selector: ":self",
        filters: [
          (row: IBitPornTorrentItem) => {
            const pct = Number(row?.free_pct ?? 0);
            return Number.isFinite(pct) && pct >= 0 ? 1 - Math.min(100, pct) / 100 : 1;
          },
        ],
      },
      uploadVolumeFactor: {
        selector: ":self",
        filters: [(row: IBitPornTorrentItem) => (row?.double_upload ? 2 : 1)],
      },
      tags: [
        { name: "置顶", selector: "sticky", color: "red" },
        { name: "精选", selector: "featured", color: "deep-purple" },
      ],
    },
  },

  list: [
    {
      urlPattern: [/\/torrents(?:\/trending)?\/?(?:[?#].*)?$/],
      mergeSearchSelectors: false,
      selectors: {
        rows: {
          selector: [
            "div[id^='t-']:has(a[href^='/api/torrents/'][href$='/download'])",
            "article:has(a[href^='/api/torrents/'][href$='/download'])",
          ],
        },
        id: {
          selector: "a[href^='/api/torrents/'][href$='/download']",
          attr: "href",
          filters: [(href: string) => href.match(/\/api\/torrents\/(\d+)\/download/)?.[1] ?? ""],
        },
        title: {
          selector: "a[href^='/torrents/']:not([tabindex='-1']):not([href*='/peers']):not([href*='/edit'])",
        },
        subTitle: {
          selector: ":self",
          elementProcess: (el: HTMLElement) =>
            Array.from(el.querySelectorAll<HTMLAnchorElement>("a[href*='tag=']"))
              .map((a) => (a.textContent || "").trim())
              .filter(Boolean)
              .join(", "),
        },
        url: {
          selector: "a[href^='/torrents/']:not([tabindex='-1']):not([href*='/peers']):not([href*='/edit'])",
          attr: "href",
        },
        link: {
          selector: "a[href^='/api/torrents/'][href$='/download']",
          attr: "href",
        },
        category: {
          selector: "a[href*='cat=']",
        },
        author: {
          selector: "a[href^='/users/']",
        },
        seeders: {
          selector: "a[href*='/peers?f=seed']",
          filters: [{ name: "parseNumber" }],
        },
        leechers: {
          selector: "a[href*='/peers?f=leech']",
          filters: [{ name: "parseNumber" }],
        },
        size: {
          selector: ["span:contains('iB')", "span:contains(' B')"],
          filters: [{ name: "parseSize" }],
        },
      },
    },
  ],

  detail: {
    urlPattern: [/\/torrents\/\d+\/?(?:[?#].*)?$/],
    selectors: {
      id: {
        selector: ":self",
        elementProcess: (doc: Document) =>
          doc.URL.match(/\/torrents\/(\d+)/)?.[1] ??
          doc
            .querySelector("a[href^='/api/torrents/'][href$='/download']")
            ?.getAttribute("href")
            ?.match(/\/api\/torrents\/(\d+)\/download/)?.[1],
      },
      title: { selector: ["main h1", "h1"] },
      link: { selector: "a[href^='/api/torrents/'][href$='/download']", attr: "href" },
    },
  },

  download: {
    requestConfig: {
      withCredentials: true,
    },
  },

  userInfo: {
    pickLast: ["name"],
    process: [
      {
        requestConfig: {
          url: "/api/me",
          responseType: "json",
        },
        selectors: {
          name: { selector: "username" },
          avatar: { selector: "avatar" },
          uploaded: { selector: "uploaded" },
          downloaded: { selector: "downloaded" },
          ratio: { selector: "ratio" },
          bonus: { selector: "bon" },
          seeding: { selector: "seeding" },
          leeching: { selector: "leeching" },
          hnrUnsatisfied: { selector: "hnr_open" },
          hnrPreWarning: { selector: "hnr_pending" },
          levelName: {
            selector: ":self",
            filters: [(me: IBitPornMeResponse) => me?.rank_name || me?.role_name || ""],
          },
          isDonor: {
            selector: "role_name",
            filters: [(role: unknown) => String(role ?? "").toLowerCase() === "supporter"],
          },
        },
      },
      {
        requestConfig: {
          url: "/api/profile/$name$",
          responseType: "json",
        },
        requestConfigTransformer: (config, userInfo, siteInstance) => {
          const fallbackName =
            String(userInfo?.name ?? "").trim() || String(siteInstance.userConfig.inputSetting?.username ?? "").trim();
          if (!fallbackName) {
            throw new NeedLoginError("Unable to resolve BitPorn username from /api/me");
          }
          config.url = `/api/profile/${encodeURIComponent(fallbackName)}`;
          return config;
        },
        selectors: {
          id: { selector: "profile.user.id" },
          joinTime: { selector: "profile.joined", filters: [parseIsoTime] },
          lastAccessAt: { selector: "profile.last_seen" },
          trueUploaded: { selector: "profile.stats.real_uploaded" },
          trueDownloaded: { selector: "profile.stats.real_downloaded" },
          trueRatio: { selector: "profile.stats.real_ratio" },
          uploads: { selector: "profile.stats.uploads" },
          posts: { selector: "profile.stats.forum_posts" },
          warnings: { selector: "profile.stats.warnings" },
          seedingSize: { selector: "profile.stats.seeding_size" },
          seedingTime: { selector: "profile.stats.seedtime" },
          averageSeedingTime: { selector: "profile.stats.avg_seedtime" },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 1,
      name: "User",
      privilege: "新用户默认等级；下载、上传、聊天、求种",
    },
    {
      id: 2,
      name: "PowerUser",
      uploaded: "1TiB",
      interval: "P1M",
      privilege: "可发送邀请",
    },
    {
      id: 3,
      name: "SuperUser",
      uploaded: "5TiB",
      interval: "P2M",
      privilege: "专属等级图标，可发送邀请",
    },
    {
      id: 4,
      name: "ExtremeUser",
      uploaded: "20TiB",
      interval: "P3M",
      privilege: "更多同时求种名额，直接发布种子，可发送邀请",
    },
    {
      id: 5,
      name: "InsaneUser",
      uploaded: "50TiB",
      interval: "P6M",
      privilege: "可编辑种子，直接发布种子，可发送邀请",
    },
    {
      id: 6,
      name: "Veteran",
      uploaded: "100TiB",
      interval: "P12M",
      privilege: "H&R 豁免，用户名特效，直接发布种子，可发送邀请",
    },
    {
      id: 7,
      name: "Seeder",
      seedingSize: "5TiB",
      interval: "P1M",
      averageSeedingTime: "P1M",
      privilege: "持有等级期间 H&R 豁免，自定义头衔",
    },
    {
      id: 8,
      name: "Archivist",
      seedingSize: "10TiB",
      interval: "P3M",
      averageSeedingTime: "P2M",
      privilege: "H&R 豁免，专属头像框，每季 1 枚全局 H&R 豁免令牌",
    },
    {
      id: 9,
      name: "BitPornMaster",
      nameAka: ["Wizard"],
      seedingSize: "500TiB",
      ratio: 20,
      interval: "P3Y",
      averageSeedingTime: "P3M19DT12H",
      privilege: "H&R 豁免，双倍上传，专属皇冠徽章",
    },
    { id: 100, name: "Supporter", groupType: "vip" },
    { id: 200, name: "Uploader", groupType: "manager" },
    { id: 201, name: "Advisor", groupType: "manager" },
    { id: 202, name: "Trustee", groupType: "manager" },
    { id: 203, name: "Torrent Moderator", groupType: "manager" },
    { id: 204, name: "Moderator", groupType: "manager" },
    { id: 205, name: "Administrator", groupType: "manager" },
    { id: 206, name: "Owner", groupType: "manager" },
  ],
};

export default class BitPorn extends PrivateSite {
  private catalogCategoryMap: Map<number, string> | null = null;

  private get apiToken(): string {
    return String(this.userConfig.inputSetting?.token ?? "").trim();
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    axiosConfig.withCredentials ??= true;
    return super.request<T>(axiosConfig, checkLogin);
  }

  /**
   * 尝试拉取并缓存 `/api/torrents/catalog` 的分类名称表（失败时静默回退到静态 CATEGORY_MAP）。
   */
  private async ensureCatalogCategories(): Promise<Map<number, string>> {
    if (this.catalogCategoryMap) {
      return this.catalogCategoryMap;
    }

    const map = new Map<number, string>(Object.entries(CATEGORY_MAP).map(([id, name]) => [Number(id), name]));

    try {
      const { data } = await this.request<IBitPornCatalogResponse>(
        { url: "/api/torrents/catalog", responseType: "json" },
        false,
      );
      for (const cat of data?.categories ?? []) {
        const label = typeof cat?.name === "string" ? cat.name : cat?.name?.en || cat?.name?.hu || cat?.slug;
        if (typeof cat?.id === "number" && label) {
          map.set(cat.id, label);
        }
      }
      this.catalogCategoryMap = map;
    } catch {
      // 未登录或接口异常时保持静态映射，不缓存以便登录恢复后重试
    }

    return map;
  }

  public override async transformSearchPage(
    doc: Document | object | any,
    searchConfig: ISearchInput,
  ): Promise<ITorrent[]> {
    const torrents = await super.transformSearchPage(doc, searchConfig);

    // 对原生 JSON 搜索结果按线上 catalog 与分辨率做一次分类/标签补全
    if (!(doc instanceof Document) && Array.isArray(doc?.items) && torrents.length > 0) {
      const categoryMap = await this.ensureCatalogCategories();
      const itemsById = new Map<string, IBitPornTorrentItem>(
        (doc.items as IBitPornTorrentItem[]).map((item) => [String(item.id), item]),
      );

      for (const torrent of torrents) {
        const raw = itemsById.get(String(torrent.id));
        if (!raw) continue;

        const catName = categoryMap.get(Number(raw.category_id));
        if (catName) {
          torrent.category = catName;
        }

        const resName = raw.resolution_id ? RESOLUTION_MAP[Number(raw.resolution_id)] : undefined;
        if (resName && resName !== "Other" && !torrent.subTitle?.includes(resName)) {
          torrent.subTitle = torrent.subTitle ? `[${resName}] ${torrent.subTitle}` : resName;
        }
      }
    }

    return torrents;
  }

  /**
   * 填写了 API Token 时优先调用兼容接口 `/api/torrents/filter`（直接获得带 rsskey 的免 Cookie 下载链接）；
   * 未填写时走浏览器会话 Cookie 的原生 `/api/torrents`。
   */
  public override async getSearchResult(
    keywords?: string,
    searchEntry: ISearchEntryRequestConfig = {},
  ): Promise<ISearchResult> {
    if (this.apiToken) {
      return this.searchWithCompatApi(keywords, searchEntry);
    }

    return super.getSearchResult(keywords, searchEntry);
  }

  private async searchWithCompatApi(
    keywords?: string,
    searchEntry: ISearchEntryRequestConfig = {},
  ): Promise<ISearchResult> {
    const result: ISearchResult = {
      data: [],
      status: EResultParseStatus.unknownError,
    };

    if (!this.allowSearch) {
      result.status = EResultParseStatus.passParse;
      result.statusMsg = "i18n.siteNotEnabled";
      return result;
    }

    const rawParams = searchEntry.requestConfig?.params ?? {};
    const params: Record<string, unknown> = {
      perPage: 100,
      sortField: "created_at",
      sortDirection: "desc",
    };
    if (keywords?.trim()) {
      params.name = keywords.trim();
    }
    if (rawParams.cat) {
      params.categories = String(rawParams.cat).split(",").filter(Boolean);
    }
    if (rawParams.res) {
      params.resolutions = String(rawParams.res).split(",").filter(Boolean);
    }
    if (rawParams.fl) {
      params.free = [100];
    }
    if (rawParams.du) {
      params.doubleup = 1;
    }
    if (rawParams.featured) {
      params.featured = 1;
    }

    try {
      const { data } = await this.request<any>(
        {
          url: "/api/torrents/filter",
          responseType: "json",
          params,
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            Accept: "application/json",
          },
        },
        false,
      );

      const rows: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
      if (rows.length === 0) {
        throw new NoTorrentsError();
      }

      const pickField = (row: object, key: string): any => get(row, `attributes.${key}`) ?? get(row, key);

      result.data = rows.map((row) => {
        const id = pickField(row, "id");
        const catId = Number(pickField(row, "category_id"));
        const resId = Number(pickField(row, "resolution_id"));
        const resText = String(pickField(row, "resolution") || RESOLUTION_MAP[resId] || "").trim();
        const freeRaw = String(pickField(row, "freeleech") ?? "0%").replace("%", "");
        const freeNum = Number(freeRaw);
        const featured = Boolean(pickField(row, "featured"));
        const doubleUpload = Boolean(pickField(row, "double_upload"));
        const internal = Boolean(pickField(row, "internal"));
        const rawUploader = pickField(row, "uploader");
        const author =
          typeof rawUploader === "object" && rawUploader !== null
            ? String(rawUploader.username ?? rawUploader.name ?? "")
            : String(rawUploader ?? "");
        const rawPoster = String(pickField(row, "meta.poster") ?? pickField(row, "poster") ?? "").trim();
        const cover =
          rawPoster && !rawPoster.includes("via.placeholder.com")
            ? this.fixLink(rawPoster, { baseURL: this.url })
            : undefined;

        const tags: ITorrentTag[] = [];
        if (featured) tags.push({ name: "精选", color: "deep-purple" });
        if (internal) tags.push({ name: "官方", color: "blue-darken-2" });

        const torrent: Partial<ITorrent> = {
          site: this.metadata.id,
          id,
          title: String(pickField(row, "name") ?? ""),
          subTitle: resText && resText.toLowerCase() !== "other" ? resText : "",
          cover,
          url: this.fixLink(String(pickField(row, "details_link") || `/torrents/${id}`), { baseURL: this.url }),
          link: this.fixLink(String(pickField(row, "download_link") || `/api/torrents/${id}/download`), {
            baseURL: this.url,
          }),
          category: String(pickField(row, "category") || CATEGORY_MAP[catId] || (catId ? catId : "")),
          size: Number(pickField(row, "size") ?? 0),
          time: parseIsoTime(pickField(row, "created_at")),
          author,
          seeders: Number(pickField(row, "seeders") ?? 0),
          leechers: Number(pickField(row, "leechers") ?? 0),
          completed: Number(pickField(row, "times_completed") ?? 0),
          comments: 0,
          status: ETorrentStatus.unknown,
          downloadVolumeFactor: Number.isFinite(freeNum) ? 1 - Math.min(100, Math.max(0, freeNum)) / 100 : undefined,
          uploadVolumeFactor: doubleUpload ? 2 : 1,
          tags,
        };

        return normalizeTorrentPromotion(torrent) as ITorrent;
      });
      result.status = EResultParseStatus.success;
    } catch (e) {
      if (e instanceof NoTorrentsError) {
        result.status = EResultParseStatus.noResults;
      } else if (e instanceof NeedLoginError || (e instanceof Error && /401|403/.test(e.message))) {
        result.status = EResultParseStatus.noUserInput;
      } else {
        result.status = EResultParseStatus.parseError;
      }
    }

    return result;
  }

  protected async parseUserInfoForName(
    flushUserInfo: Partial<IUserInfo>,
    dataDocument: IBitPornMeResponse,
  ): Promise<Partial<IUserInfo>> {
    const username = typeof dataDocument?.username === "string" ? dataDocument.username.trim() : "";
    if (username) {
      flushUserInfo.name = username;
    }
    return flushUserInfo;
  }

  protected async parseUserInfoForAvatar(
    flushUserInfo: Partial<IUserInfo>,
    dataDocument: IBitPornMeResponse,
  ): Promise<Partial<IUserInfo>> {
    const raw = typeof dataDocument?.avatar === "string" ? dataDocument.avatar.trim() : "";
    if (raw) {
      flushUserInfo.avatar = new URL(raw, this.url).toString();
    }
    return flushUserInfo;
  }

  /** 下载量为 0 时服务端返回 `ratio: null`，留空由 fixRatio 统一推导为 Infinity / -Infinity */
  protected async parseUserInfoForRatio(
    flushUserInfo: Partial<IUserInfo>,
    dataDocument: IBitPornMeResponse,
  ): Promise<Partial<IUserInfo>> {
    if (typeof dataDocument?.ratio === "number" && Number.isFinite(dataDocument.ratio)) {
      flushUserInfo.ratio = dataDocument.ratio;
    }
    return flushUserInfo;
  }

  protected async parseUserInfoForTrueRatio(
    flushUserInfo: Partial<IUserInfo>,
    dataDocument: IBitPornProfileResponse,
  ): Promise<Partial<IUserInfo>> {
    const realRatio = dataDocument?.profile?.stats?.real_ratio;
    if (typeof realRatio === "number" && Number.isFinite(realRatio)) {
      flushUserInfo.trueRatio = realRatio;
    }
    return flushUserInfo;
  }

  protected async parseUserInfoForLastAccessAt(
    flushUserInfo: Partial<IUserInfo>,
    dataDocument: IBitPornProfileResponse,
  ): Promise<Partial<IUserInfo>> {
    const profile = dataDocument?.profile;
    const stats = profile?.stats;

    const lastSeen = parseIsoTime(profile?.last_seen);
    if (lastSeen !== undefined) {
      flushUserInfo.lastAccessAt = lastSeen;
    } else if (profile?.online) {
      flushUserInfo.lastAccessAt = Date.now();
    }

    if (!flushUserInfo.name && profile?.user?.username) {
      flushUserInfo.name = profile.user.username;
    }
    if (!flushUserInfo.avatar && typeof profile?.user?.avatar === "string" && profile.user.avatar.trim()) {
      flushUserInfo.avatar = new URL(profile.user.avatar.trim(), this.url).toString();
    }
    if (!flushUserInfo.levelName && profile?.rank) {
      flushUserInfo.levelName = profile.rank;
    }
    if (Array.isArray(profile?.roles)) {
      const isSupporter = profile.roles.some((r) =>
        String(typeof r === "object" && r !== null ? (r.slug ?? r.name ?? "") : r)
          .toLowerCase()
          .includes("supporter"),
      );
      if (isSupporter) flushUserInfo.isDonor = true;
    }

    if (typeof profile?.user?.badge === "string") {
      const [roleSlug = "", rankSlug = ""] = profile.user.badge.split("~");
      if (roleSlug === "supporter") {
        flushUserInfo.isDonor = true;
      }
      if (!flushUserInfo.levelName && RANK_SLUG_MAP[rankSlug]) {
        flushUserInfo.levelName = RANK_SLUG_MAP[rankSlug];
      }
    }

    // 若 /api/me 未返回统计字段，从 /api/profile/{name} 的 stats 回填
    if (stats) {
      if (typeof flushUserInfo.uploaded !== "number" && typeof stats.uploaded === "number") {
        flushUserInfo.uploaded = stats.uploaded;
      }
      if (typeof flushUserInfo.downloaded !== "number" && typeof stats.downloaded === "number") {
        flushUserInfo.downloaded = stats.downloaded;
      }
      if (typeof flushUserInfo.ratio !== "number" && typeof stats.ratio === "number" && Number.isFinite(stats.ratio)) {
        flushUserInfo.ratio = stats.ratio;
      }
      if (typeof flushUserInfo.bonus !== "number" && typeof stats.bon === "number") {
        flushUserInfo.bonus = stats.bon;
      }
      if (typeof flushUserInfo.seeding !== "number" && typeof stats.seeding === "number") {
        flushUserInfo.seeding = stats.seeding;
      }
      if (typeof flushUserInfo.leeching !== "number" && typeof stats.leeching === "number") {
        flushUserInfo.leeching = stats.leeching;
      }
    }

    return flushUserInfo;
  }

  /**
   * 用浏览器会话 Cookie 并行补取时魔、邀请数与未读通知（无 Cookie 或单步失败时静默跳过）。
   */
  private async enrichAuxCookieFields(userInfo: IUserInfo, includeProfile: boolean = false): Promise<void> {
    if (!userInfo.name) return;

    const encodedName = encodeURIComponent(String(userInfo.name));
    const [earningRes, invitesRes, unreadRes, profileRes, meRes] = await Promise.allSettled([
      this.request<{ per_hour?: number }>(
        { url: `/api/profile/${encodedName}/bon/earning`, responseType: "json" },
        false,
      ),
      this.request<{ left?: number }>({ url: "/api/invites", responseType: "json" }, false),
      this.request<{ unread?: number }>({ url: "/api/notifications/unread", responseType: "json" }, false),
      includeProfile
        ? this.request<IBitPornProfileResponse>({ url: `/api/profile/${encodedName}`, responseType: "json" }, false)
        : Promise.resolve(null),
      includeProfile
        ? this.request<IBitPornMeResponse>({ url: "/api/me", responseType: "json" }, false)
        : Promise.resolve(null),
    ]);

    if (earningRes.status === "fulfilled" && typeof earningRes.value.data?.per_hour === "number") {
      userInfo.bonusPerHour = earningRes.value.data.per_hour;
    }
    if (invitesRes.status === "fulfilled" && typeof invitesRes.value.data?.left === "number") {
      userInfo.invites = invitesRes.value.data.left;
    }
    if (unreadRes.status === "fulfilled" && typeof unreadRes.value.data?.unread === "number") {
      userInfo.messageCount = unreadRes.value.data.unread;
    }

    if (includeProfile && meRes.status === "fulfilled" && meRes.value?.data) {
      const me = meRes.value.data;
      await this.parseUserInfoForAvatar(userInfo, me);
      if (typeof me.hnr_pending === "number") {
        userInfo.hnrPreWarning = me.hnr_pending;
      }
      if (String(me.role_name ?? "").toLowerCase() === "supporter") {
        userInfo.isDonor = true;
      }
    }

    if (includeProfile && profileRes.status === "fulfilled" && profileRes.value?.data?.profile) {
      const profileData = profileRes.value.data;
      const profile = profileData.profile!;
      const stats = profile.stats;

      if (typeof profile.user?.id === "number") userInfo.id = profile.user.id;
      if (!userInfo.avatar && typeof profile.user?.avatar === "string" && profile.user.avatar.trim()) {
        userInfo.avatar = new URL(profile.user.avatar.trim(), this.url).toString();
      }
      const joined = parseIsoTime(profile.joined);
      if (joined !== undefined) userInfo.joinTime = joined;
      await this.parseUserInfoForLastAccessAt(userInfo, profileData);
      await this.parseUserInfoForTrueRatio(userInfo, profileData);

      if (stats) {
        if (typeof stats.real_uploaded === "number") userInfo.trueUploaded = stats.real_uploaded;
        if (typeof stats.real_downloaded === "number") userInfo.trueDownloaded = stats.real_downloaded;
        if (typeof stats.uploads === "number") userInfo.uploads = stats.uploads;
        if (typeof stats.forum_posts === "number") userInfo.posts = stats.forum_posts;
        if (typeof stats.warnings === "number") userInfo.warnings = stats.warnings;
        if (typeof stats.seeding_size === "number") userInfo.seedingSize = stats.seeding_size;
        if (typeof stats.seedtime === "number") userInfo.seedingTime = stats.seedtime;
        if (typeof stats.avg_seedtime === "number") userInfo.averageSeedingTime = stats.avg_seedtime;
      }
    }
  }

  /**
   * 填写了 API Token 时优先请求 `/api/user`（Bearer），若有浏览器 Cookie 再并行静默补齐扩展统计；
   * 未填写时走浏览器会话 Cookie 的 `/api/me` + `/api/profile/{name}` 全量流程。
   */
  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    if (!this.allowQueryUserInfo) {
      return {
        status: EResultParseStatus.passParse,
        updateAt: +new Date(),
        site: this.metadata.id,
      };
    }

    if (this.apiToken) {
      const userInfo = await this.getUserInfoFromCompatApi(lastUserInfo);
      if (userInfo.status === EResultParseStatus.success) {
        await this.enrichAuxCookieFields(userInfo, true);
      }
      return userInfo;
    }

    const userInfo = await super.getUserInfoResult({
      ...lastUserInfo,
      name: lastUserInfo.name || this.userConfig.inputSetting?.username,
    });
    if (userInfo.status === EResultParseStatus.success) {
      await this.enrichAuxCookieFields(userInfo, false);
    }
    return userInfo;
  }

  private async getUserInfoFromCompatApi(lastUserInfo: Partial<IUserInfo>): Promise<IUserInfo> {
    const flushUserInfo: IUserInfo = {
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
      id: lastUserInfo.id,
      name: lastUserInfo.name,
    };

    try {
      const { data } = await this.request<IBitPornCompatUserResponse>(
        {
          url: "/api/user",
          responseType: "json",
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            Accept: "application/json",
          },
        },
        false,
      );

      if (!data?.username) {
        throw new NoUserInputError("API Token");
      }

      flushUserInfo.name = data.username;
      if (data.group) {
        flushUserInfo.levelName = data.group;
      }
      flushUserInfo.uploaded = this.getFieldData(data, { selector: "uploaded", filters: [{ name: "parseSize" }] });
      flushUserInfo.downloaded = this.getFieldData(data, { selector: "downloaded", filters: [{ name: "parseSize" }] });
      if (data.ratio !== null && data.ratio !== undefined && data.ratio !== "") {
        const parsedRatio = this.getFieldData(data, { selector: "ratio", filters: [{ name: "parseNumber" }] });
        if (typeof parsedRatio === "number" && Number.isFinite(parsedRatio)) {
          flushUserInfo.ratio = parsedRatio;
        }
      }
      flushUserInfo.bonus = this.getFieldData(data, { selector: "seedbonus", filters: [{ name: "parseNumber" }] });
      flushUserInfo.seeding = this.getFieldData(data, { selector: "seeding", filters: [{ name: "parseNumber" }] });
      flushUserInfo.leeching = this.getFieldData(data, { selector: "leeching", filters: [{ name: "parseNumber" }] });
      flushUserInfo.hnrUnsatisfied = this.getFieldData(data, {
        selector: "hit_and_runs",
        filters: [{ name: "parseNumber" }],
      });

      if (this.metadata.levelRequirements && flushUserInfo.levelName) {
        flushUserInfo.levelId = this.guessUserLevelId(flushUserInfo);
      }

      flushUserInfo.status = EResultParseStatus.success;
    } catch (e) {
      if (e instanceof NoUserInputError || (e instanceof Error && /401|403/.test(e.message))) {
        flushUserInfo.status = EResultParseStatus.noUserInput;
      } else {
        flushUserInfo.status = EResultParseStatus.parseError;
      }
    }

    return flushUserInfo;
  }

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    if (!torrent.link && /^\d+$/.test(String(torrent.id ?? ""))) {
      torrent.link = this.fixLink(`/api/torrents/${torrent.id}/download`, { baseURL: this.url });
    }
    return super.getTorrentDownloadLink(torrent);
  }
}

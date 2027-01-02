import type { AxiosRequestConfig, AxiosResponse } from "axios";
import urlJoin from "url-join";
import { omit, toMerged } from "es-toolkit";
import { get } from "es-toolkit/compat";

import PrivateSite from "./AbstractPrivateSite";
import {
  type TSchemaMetadata,
  ETorrentStatus,
  EResultParseStatus,
  type ISiteMetadata,
  type IUserInfo,
  NeedLoginError,
  NoUserInputError,
  type ITorrent,
  type ISearchInput,
  type ITorrentTag,
  type ISearchCategories,
} from "../types";
import { parseTimeToLiveToDate, parseValidTimeString, sizePattern } from "../utils";

type TUserInfoTransKey =
  "id" | "seedingSize" | "joinTime" | "averageSeedingTime" | "invites" | "ratio" | "trueRatio" | "lastAccessAt";

/**
 * Trans Map
 * Source: https://github.com/HDInnovations/UNIT3D-Community-Edition/commit/cb1efe0868caf771b9917c090a79b28b4e183b74
 */
export const userInfoTrans: Record<TUserInfoTransKey, string[]> = {
  id: ["User ID", "用户 ID", "用ID", "用户ID"],
  seedingSize: ["Seeding Size", "Seeding size", "做种体积", "做種體積"],
  joinTime: ["Registration date", "注册日期", "註冊日期"],
  averageSeedingTime: ["Average Seedtime", "Average seedtime", "平均做种时间", "平均做種時間"],
  invites: ["Invites", "邀请", "邀請"],
  ratio: ["Ratio", "分享率", "比率"],
  trueRatio: ["Real Ratio", "真实分享率", "真實比率"],
  lastAccessAt: ["Last login", "Last Login", "上次登录时间", "上次登入"],
};

/**
 * 从 UNIT3D JSON API 的种子行中取字段。
 * 行内字段既可能挂在 `attributes` 下，也可能被拍平到顶层，两种都取。
 */
export function pick<T>(row: object, key: string, fallback?: T): T {
  const value = get(row, `attributes.${key}`);
  if (value !== undefined && value !== null && value !== "") {
    return value as T;
  }

  const flat = get(row, key);
  if (flat !== undefined && flat !== null && flat !== "") {
    return flat as T;
  }

  return fallback as T;
}

/**
 * 仅从 `attributes` 取值。
 * 顶层还挂着 JSON:API 的 `type`（恒为 "torrents"）、`id` 等元字段，
 * 若像 pick 那样回落顶层，会把资源的 type 误当成种子的媒介类型。
 */
export function pickAttr<T>(row: object, key: string, fallback?: T): T {
  const value = get(row, `attributes.${key}`);
  if (value !== undefined && value !== null && value !== "") {
    return value as T;
  }

  return fallback as T;
}

/**
 * UNIT3D `/api/torrents/filter` 返回行里与促销/发布相关的公共字段。
 * 行内字段既可能挂在 `attributes` 下，也可能被拍平到顶层（两种都声明，配合 pick 使用）。
 * 各站点定义在此之上按需扩展即可，不必再各写一份。
 */
export interface IUnit3DRawTorrent {
  attributes?: {
    freeleech?: string;
    double_upload?: boolean;
    featured?: boolean;
    internal?: boolean;
  };
  freeleech?: string;
  double_upload?: boolean;
  featured?: boolean;
  internal?: boolean;
  [key: string]: unknown;
}

/**
 * UNIT3D 的 `freeleech` 字段是「免费比例」（0~100，100 = 全免），下载计费比例 = 1 - free%。
 * 依据 UNIT3D 源码：
 *  - `App\Jobs\ProcessAnnounce`：`creditedDownloadedDelta = $downloadedDelta * (100 - min(100, $torrent->percentFree)) / 100`
 *  - `App\Services\Unit3dAnnounce::addTorrent`：`download_factor => max(0, 100 - $torrent->free)`
 * 与 Jackett 的 Unit3D API 定义一致（如 `aither-api.yml`：25% → 0.75、75% → 0.25、100% → 0、featured → 0/2）。
 */
export const freeleechFactorMap: Record<string, number> = {
  "0%": 1,
  "100%": 0,
  "75%": 0.25,
  "50%": 0.5,
  "25%": 0.75,
};

export const CategoryFree: ISearchCategories = {
  name: "Buff",
  key: "free",
  options: [
    { name: "0% Freeleech", value: 0 },
    { name: "25% Free", value: 25 },
    { name: "50% Free", value: 50 },
    { name: "75% Free", value: 75 },
    { name: "100% Free", value: 100 },
    { name: "双倍上传", value: "doubleup" },
    { name: "精选", value: "featured" },
    { name: "Refundable", value: "refundable" },
  ],
  cross: { mode: "custom" },
  generateRequestConfig: (selectedOptions) => {
    const params: Record<string, any> = { free: [] };
    (selectedOptions as Array<number | string>).forEach((value) => {
      if (value === "doubleup" || value === "featured" || value === "refundable") {
        params[value] = 1;
      } else {
        params.free.push(value);
      }
    });
    return { requestConfig: { params } };
  },
};

const unit3dUserTorrentLinkSelectors = [
  "a.user-active__name",
  "a.user-torrents__name",
  "a.user-uploads__name",
  "a.view-torrent",
  "a.torrent-search--list__name",
  "a[href*='/torrents/']:not([href*='/download']):not([href*='/peers']):not([href*='/history'])",
];

/**
 * UNIT3D 用户种子相关子页面配置：
 * - /users/{username}/active   （新版：当前做种 / 当前下载，Livewire user-active）
 * - /users/{username}/torrents （新版：种子历史 完成/未完成/H&R，Livewire user-torrents）
 * - /users/{username}/history  （旧版/改版：种子历史）
 * - /users/{username}/uploads  （发布种子，Livewire user-uploads）
 * - /users/{username}/peers    （旧版/改版：当前做种/下载）
 * - /users/{username}/bookmarks（收藏列表）
 */
export const unit3dUserPagesListMetadata: NonNullable<ISiteMetadata["list"]>[number] = {
  urlPattern: ["/users/[^/]+/(?:active|history|torrents|uploads|peers|bookmarks)(?:/?$|\\?|#)"],
  mergeSearchSelectors: false,
  selectors: {
    rows: {
      selector: ["table.data-table > tbody > tr", "div.table-responsive table > tbody > tr", "table > tbody > tr"],
      filter: (rows: HTMLElement[] | null): HTMLElement[] | null => {
        if (!Array.isArray(rows)) return rows;

        // 仅保留包含种子详情链接的行，并按 torrent_id 去重（多客户端同时做种同一资源时 active 页会出现重复行）
        const seenIds = new Set<string>();
        return rows.filter((row) => {
          const link = Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href*='/torrents/']")).find((a) => {
            const href = a.getAttribute("href") || "";
            return /\/torrents\/\d+/.test(href) && !/\/(?:download|download_check|peers|history)\b/.test(href);
          });
          const id = link?.getAttribute("href")?.match(/\/torrents\/(\d+)/)?.[1];
          if (!id || seenIds.has(id)) {
            return false;
          }
          seenIds.add(id);
          return true;
        });
      },
    },
    id: {
      selector: unit3dUserTorrentLinkSelectors,
      attr: "href",
      filters: [(query: string) => query.match(/\/torrents\/(\d+)/)?.[1] ?? ""],
    },
    title: {
      selector: unit3dUserTorrentLinkSelectors,
    },
    subTitle: {
      text: "",
    },
    url: {
      selector: unit3dUserTorrentLinkSelectors,
      attr: "href",
    },
    link: {
      selector: ["a[href*='/download/']", "a[href*='/download_check/']", ...unit3dUserTorrentLinkSelectors],
      attr: "href",
      filters: [
        (query: string) => {
          if (query.includes("/download_check/")) {
            return query.replace("/download_check/", "/download/");
          }
          if (query.includes("/download/")) {
            return query;
          }
          const idMatch = query.match(/\/torrents\/(\d+)/);
          return idMatch ? `/torrents/download/${idMatch[1]}` : query;
        },
      ],
    },
    size: {
      selector: [
        "td.user-active__size",
        "td.user-torrents__size",
        "td.user-uploads__size",
        "td.torrent-search--list__size",
        'td > span.text-blue:contains("B")',
        ":self",
      ],
      switchFilters: {
        ":self": [
          (text: string) => {
            const match = text.match(sizePattern);
            return match ? match[0] : "";
          },
          { name: "parseSize" },
        ],
      },
      filters: [{ name: "parseSize" }],
    },
    seeders: {
      selector: [
        "td.user-active__seeders",
        "td.user-torrents__seeders",
        "td.user-uploads__seeders",
        "a.torrent__seeder-count",
        'a[href*="/peers"] > span.text-green',
        "td.torrent-search--list__seeders",
      ],
      filters: [{ name: "parseNumber" }],
    },
    leechers: {
      selector: [
        "td.user-active__leechers",
        "td.user-torrents__leechers",
        "td.user-uploads__leechers",
        "a.torrent__leecher-count",
        'a[href*="/peers"] > span.text-red',
        "td.torrent-search--list__leechers",
      ],
      filters: [{ name: "parseNumber" }],
    },
    completed: {
      selector: [
        "td.user-active__times",
        "td.user-torrents__times",
        "td.user-uploads__times",
        "a.torrent__times-completed-count",
        'a[href*="/history"] > span.text-orange',
        "td.torrent-search--list__completed",
      ],
      filters: [{ name: "parseNumber" }],
    },
    comments: {
      selector: ["td.user-uploads__comments", 'a[href*="#comments"]', "i.torrent-icons__comments"],
      filters: [{ name: "parseNumber" }],
    },
    uploaded: {
      selector: [
        "td.user-active__uploaded",
        "td.user-torrents__upload > span.text-blue",
        "td.user-torrents__upload > span:last-child",
        "td.user-torrents__upload",
      ],
      filters: [{ name: "parseSize" }],
    },
    downloaded: {
      selector: [
        "td.user-active__downloaded",
        "td.user-torrents__download > span.text-orange",
        "td.user-torrents__download > span:last-child",
        "td.user-torrents__download",
      ],
      filters: [{ name: "parseSize" }],
    },
    trueUploaded: {
      selector: ["td.user-torrents__upload > span.text-green"],
      filters: [{ name: "parseSize" }],
    },
    trueDownloaded: {
      selector: ["td.user-torrents__download > span.text-red"],
      filters: [{ name: "parseSize" }],
    },
    ratio: {
      selector: ["td.user-torrents__ratio"],
      text: "",
      filters: [
        (query: string) => {
          const raw = String(query || "").trim();
          if (!raw || raw === "---" || raw === "-" || /^n\/a$/i.test(raw)) return "";
          if (/^(?:inf\.?|∞)$/i.test(raw)) return Infinity;
          const num = parseFloat(raw.replace(/,/g, ""));
          return Number.isFinite(num) ? num : raw;
        },
      ],
    },
    seedingTime: {
      selector: ["td.user-torrents__seedtime"],
      text: "",
    },
    leechingTime: {
      selector: ["td.user-torrents__leechtime"],
      text: "",
    },
    time: {
      selector: [
        "td.user-uploads__created-at time",
        "td.user-torrents__created-at time",
        "td.user-active__created-at time",
        "time",
      ],
      text: "",
      elementProcess: (element: HTMLElement) => {
        const raw = (
          element.getAttribute("title") ||
          element.getAttribute("datetime") ||
          element.textContent ||
          ""
        ).trim();
        if (!raw || /^n\/a$/i.test(raw)) return "";
        const parsed = parseValidTimeString(raw);
        if (typeof parsed === "number" && Number.isFinite(parsed)) {
          return parsed;
        }
        const ttl = parseTimeToLiveToDate(raw);
        return typeof ttl === "number" && Number.isFinite(ttl) ? ttl : "";
      },
    },
    status: {
      selector: [
        "td.torrent-activity-indicator--seeding",
        "td.torrent-activity-indicator--leeching",
        "td.torrent-activity-indicator--completed",
        "span.torrent-icons > i.torrent-icons",
      ],
      text: ETorrentStatus.unknown,
      case: {
        "td.torrent-activity-indicator--seeding, i.fa-arrow-circle-up": ETorrentStatus.seeding,
        "td.torrent-activity-indicator--leeching, i.fa-arrow-circle-down": ETorrentStatus.downloading,
        "i.fa-do-not-enter": ETorrentStatus.inactive,
        "td.torrent-activity-indicator--completed, i.fa-thumbs-down": ETorrentStatus.completed,
      },
    },
    progress: {
      selector: [
        "td.user-active__progress",
        "td.torrent-activity-indicator--seeding",
        "td.torrent-activity-indicator--completed",
        "span.torrent-icons > i.torrent-icons",
      ],
      text: 0,
      elementProcess: (element: HTMLElement) => {
        if (element.classList.contains("user-active__progress")) {
          const text = element.getAttribute("title") || element.textContent || "";
          const match = text.match(/([\d.]+)\s*%/);
          return match ? Math.min(100, parseFloat(match[1])) : 0;
        }
        if (
          element.classList.contains("torrent-activity-indicator--seeding") ||
          element.classList.contains("torrent-activity-indicator--completed") ||
          element.classList.contains("fa-arrow-circle-up") ||
          element.classList.contains("fa-thumbs-down")
        ) {
          return 100;
        }
        return 0;
      },
    },
    tags: [
      {
        name: "Free",
        selector:
          "i.fa-star.text-gold, i.fa-globe, i.torrent-icons__freeleech.fa-star, i.torrent-icons__freeleech.fa-calendar-star, i[title*='100%'], span[title*='100%'], i.torrent-icons__featured, i[title*='Featured'], span[title*='feature'], i[data-original-title*='Featured'], i[data-original-title*='Free']",
        color: "blue",
      },
      {
        name: "2xUp",
        selector:
          "i.fa-gem.text-green, i.fa-chevron-double-up, i.torrent-icons__double-upload, i.torrent-icons__featured, i[title*='Double Upload'], i[title*='Featured'], span[title*='feature'], i[data-original-title*='Double Upload'], i[data-original-title*='Featured']",
        color: "lime",
      },
      { name: "25%", selector: "i[title*='75%'], span[title*='75%']", color: "purple" },
      { name: "50%", selector: "i[title*='50%'], span[title*='50%']", color: "deep-orange-darken-1" },
      { name: "75%", selector: "i[title*='25%'], span[title*='25%']", color: "lime-darken-3" },
      { name: "Internal", selector: "i.torrent-icons__internal, i.fa-magic", color: "purple" },
      { name: "个人发布", selector: "i.torrent-icons__personal-release", color: "purple" },
    ],
  },
};

/** 本引擎一定会提供的键；列出来之后消费方读它们不必再写非空断言 */
type TMetadataKeys = "version" | "timezoneOffset" | "search" | "list" | "detail" | "userInfo";

export const SchemaMetadata: TSchemaMetadata<TMetadataKeys> = {
  version: 0,
  timezoneOffset: "+0000",
  search: {
    keywordPath: "params.name",
    requestConfig: {
      url: "/torrents/",
      responseType: "document",
      params: {
        perPage: 100,
      },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.params?.name) {
            config.params.imdbId = config.params.name;
            delete config.params.name;
          }
          return config!;
        },
      },
      tmdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.params?.name) {
            config.params.tmdbId = config.params.name;
            delete config.params.name;
          }
          return config!;
        },
      },
    },
    selectors: {
      rows: {
        selector: [
          "div.torrent-search--list__results > table:first > tbody > tr", // 新版布局
          "div.table-responsive table > tbody > tr", // 旧版布局
        ],
        filter: (rows: HTMLElement[] | null): HTMLElement[] | null => {
          if (!Array.isArray(rows)) return rows;

          return rows.filter((row) =>
            Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href*='/torrents/']")).some((link) => {
              const href = link.getAttribute("href") || "";
              return /\/torrents\/\d+/.test(href) && !href.includes("/download");
            }),
          );
        },
      },

      /**
       * 未发现 Unit3D 站点对于种子列表有太大改动，所以直接硬写选择器而不是和 NPHP 一样自动生成
       * based on: https://github.com/HDInnovations/UNIT3D-Community-Edition/blob/cb1efe0868caf771b9917c090a79b28b4e183b74
       */
      id: {
        selector: ["a.view-torrent", "a.torrent-search--list__name"],
        attr: "href",
        filters: [(query: string) => query.match(/\/torrents\/(\d+)/)![1]],
      },
      title: {
        selector: ["a.view-torrent", "a.torrent-search--list__name"],
      },
      subTitle: {
        text: "", // Unit3D 并不在种子列表页显示副标题，或者说他们就没有副标题的设计
      },
      // Only present when the user enables show_poster; missing posters fall back to a via.placeholder.com image
      cover: {
        selector: "img.torrent-search--list__poster-img",
        attr: "src",
        filters: [(src: string) => (src.includes("via.placeholder.com") ? "" : src)],
      },
      url: {
        selector: ["a.view-torrent", "a.torrent-search--list__name"],
        attr: "href",
      },
      // /resources/views/torrent/results.blade.php#L367-L381
      link: {
        selector: ["a[href*='/download/']", "a[href*='/download_check/']"],
        attr: "href",
        filters: [(query: string) => query.replace("/download_check/", "/download/")],
      },
      // /resources/views/torrent/results.blade.php#L399-L401
      time: {
        selector: ["time"],
        elementProcess: (element: any) => {
          if (!element) return undefined;
          // 优先使用title属性
          if (element.title) {
            return parseValidTimeString(element.title);
          } else {
            const textContent = element.textContent || element.innerText || "";
            return parseTimeToLiveToDate(textContent);
          }
        },
      },
      // /resources/views/torrent/results.blade.php#L402-L404
      size: {
        selector: ['td>span.text-blue:contains("B")', "td.torrent-search--list__size"],
      },
      // /resources/views/torrent/results.blade.php#L166-L184
      author: {
        selector: ["span:has( > i.fa-upload)", "span.torrent-search--list__uploader"],
        filters: [
          (query: string) => query.replace(/ +\(/, " ("), // 防止可以看见匿名等级的用户中间有一堆空格。。。
        ],
      },
      // /resources/views/torrent/results.blade.php#L95-L113
      category: {
        selector: [
          'a[href*="/categories/"] > div > img[data-original-title]',
          'a[href*="/categories/"] > div > i[data-original-title]',
          "div.torrent-search--list__category img",
        ],
        elementProcess: (element: any) => {
          if (!element) return "";

          // Handle Unit3D original format (data-original-title)
          if (element.dataset && element.dataset.originalTitle) {
            const title = element.dataset.originalTitle;
            // {{ $torrent->category->name }} {{ strtolower(trans('torrent.torrent')) }}
            return title.split(" ").slice(0, -1).join(" ");
          }

          // Handle Blutopia style (alt attribute)
          if (element.getAttribute && element.getAttribute("alt")) {
            return element.getAttribute("alt");
          }

          return "";
        },
      },

      // /resources/views/torrent/results.blade.php#L405-L426
      seeders: {
        selector: ['a[href*="/peers"] > span.text-green', "td.torrent-search--list__seeders"],
      },
      leechers: {
        selector: ['a[href*="/peers"] > span.text-red', "td.torrent-search--list__leechers"],
      },
      completed: {
        selector: ['a[href*="/history"] > span.text-orange', "td.torrent-search--list__completed"],
      },

      // /resources/views/torrent/results.blade.php#L213-L219
      comments: {
        selector: ['a[href*="#comments"]', "i.torrent-icons__comments"],
        filters: [{ name: "parseNumber" }], // 空值返回 0
      },

      // refs: https://github.com/HDInnovations/UNIT3D/commit/88dd691716de270bd6738c3b911601a0dd3ff905
      status: {
        selector: [
          "td.torrent-activity-indicator--seeding",
          "td.torrent-activity-indicator--leeching",
          "td.torrent-activity-indicator--completed",
          "span.torrent-icons > i.torrent-icons",
        ],
        text: ETorrentStatus.unknown,
        case: {
          "td.torrent-activity-indicator--seeding, i.fa-arrow-circle-up": ETorrentStatus.seeding, // 做种!
          "td.torrent-activity-indicator--leeching, i.fa-arrow-circle-down": ETorrentStatus.downloading, // 吸血!
          "i.fa-do-not-enter": ETorrentStatus.inactive, // 未完成!
          "td.torrent-activity-indicator--completed, i.fa-thumbs-down": ETorrentStatus.completed, // 撤种!
        },
      },
      progress: {
        selector: [
          "td.torrent-activity-indicator--seeding",
          "td.torrent-activity-indicator--completed",
          "span.torrent-icons > i.torrent-icons",
        ],
        text: 0,
        case: {
          "td.torrent-activity-indicator--seeding, td.torrent-activity-indicator--completed, i.fa-arrow-circle-up, i.fa-thumbs-down": 100,
        },
      },
      tags: [
        {
          name: "Free",
          selector:
            "i.fa-star.text-gold, i.fa-globe, i.torrent-icons__freeleech.fa-star, i.torrent-icons__freeleech.fa-calendar-star, i[title*='100%'], span[title*='100%'], i.torrent-icons__featured, i[title*='Featured'], span[title*='feature'], i[data-original-title*='Featured'], i[data-original-title*='Free']",
          color: "blue",
        },
        {
          name: "2xUp",
          selector:
            "i.fa-gem.text-green, i.fa-chevron-double-up, i.torrent-icons__double-upload, i.torrent-icons__featured, i[title*='Double Upload'], i[title*='Featured'], span[title*='feature'], i[data-original-title*='Double Upload'], i[data-original-title*='Featured']",
          color: "lime",
        },
        // UNIT3D 的 freeleech 是「免费比例」（DB 0~100，100 = 全免）：
        // ProcessAnnounce 里 creditedDownloadedDelta = downloadedDelta * (100 - free) / 100，
        // Unit3dAnnounce 里 download_factor = max(0, 100 - free)。
        // 所以图标标题里的 "75% Free" 实际按 25% 计费；标签名沿用本仓库的「计费比例」口径：
        // 75% Free → "25%"，50% Free → "50%"，25% Free → "75%"。
        {
          name: "25%",
          selector: "i[title*='75%'], span[title*='75%']",
          color: "purple",
        },
        {
          name: "50%",
          selector: "i[title*='50%'], span[title*='50%']",
          color: "deep-orange-darken-1",
        },
        {
          name: "75%",
          selector: "i[title*='25%'], span[title*='25%']",
          color: "lime-darken-3",
        },
        {
          name: "置顶",
          selector: "i.fa-thumbtack",
          color: "red",
        },
        {
          name: "可退款",
          selector: "i.fa-percentage, i[title*='Refundable']",
          color: "gray",
        },
        {
          name: "Internal",
          selector: "i.torrent-icons__internal",
          color: "purple",
        },
        {
          name: "个人发布",
          selector: "i.torrent-icons__personal-release",
          color: "purple",
        },
        {
          name: "Highspeed",
          selector: "i.torrent-icons__highspeed",
          color: "red",
        },
        {
          name: "Trump",
          selector: "i.torrent-icons__torrent-trump",
          color: "red",
        },
      ],
    },
  },

  list: [
    // 用户种子子页排在泛匹配的 /torrents 之前，transformListPage 按顺序首条命中即停；
    // 不要把 /users/.../torrents 写进下方 excludeUrlPattern（page.ts 会把整个 list 的 excludeUrlPattern 拍平做全局排除）
    unit3dUserPagesListMetadata,
    {
      urlPattern: ["/torrents(?:/?$|\\?[^/]*$)"],
      excludeUrlPattern: ["/torrents?view=card", "/torrents?view=grouped", "/torrents?view=poster"],
    },
    {
      urlPattern: ["/torrents/similar/"],
      mergeSearchSelectors: false,
      selectors: {
        rows: {
          selector: [
            "table.similar-torrents__torrents > tbody > tr",
            "table > tbody > tr:has(td a[href*='/torrents/download/'])",
          ],
        },
        id: {
          selector: ["a[href*='/torrents/']:not([href*='/download'])"],
          attr: "href",
          filters: [(query: string) => query.match(/\/torrents\/(\d+)/)![1]],
        },
        title: {
          selector: ["a[href*='/torrents/']:not([href*='/download'])"],
        },
        url: {
          selector: ["a[href*='/torrents/']:not([href*='/download'])"],
          attr: "href",
        },
        link: {
          selector: ["a[href*='/download/']", "a[href*='/download_check/']"],
          attr: "href",
          filters: [(query: string) => query.replace("/download_check/", "/download/")],
        },
      },
    },
  ],

  detail: {
    urlPattern: ["/torrents/\\d+"],
    selectors: {
      id: {
        selector: ":self",
        elementProcess: (element: Document) => {
          // 首先尝试从页面的 URL 中获取 ID
          const url = element.URL;
          const idMatch = url.match(/\/torrents\/(\d+)/);
          if (idMatch && idMatch.length >= 2) {
            return idMatch[1];
          }

          // 如果 URL 中没有 ID，则尝试从页面解析 a[href*='/torrents/']
          const torrentLink = element.querySelector("a[href*='/torrents/']");
          if (torrentLink) {
            const href = torrentLink.getAttribute("href");
            const idMatchFromHref = href?.match(/\/torrents\/(\d+)/);
            if (idMatchFromHref && idMatchFromHref.length >= 2) {
              return idMatchFromHref[1];
            }
          }

          // 如果还是没有，那么我们尽力了，返回undefined
          return undefined;
        },
      },

      title: {
        selector: [
          // refs: https://github.com/HDInnovations/UNIT3D/blob/b5d93fdbe493040a1fa1124d2c8499ee0b180937/resources/views/torrent/show.blade.php#L48-L50
          "h1.torrent__name",
          "html > body > title",
        ],
        switchFilters: {
          "html > body > title": [
            (title: string) => {
              // {{ $torrent->name }} - {{ __('torrent.torrents') }} - {{ config('other.title') }}
              const titleMatch = title.match(/^(.*) - .* - .+$/);
              if (titleMatch && titleMatch.length >= 2) {
                return titleMatch[1];
              }
              return title;
            },
          ],
        },
      },
      link: {
        selector: ["a[href*='/download/']", "a[href*='/download_check/']"],
        attr: "href",
      },
    },
  },

  userInfo: {
    pickLast: ["name"],
    selectors: {
      // '/'
      name: {
        selector: ["a[href*='/users/'][href*='settings']:first"],
        attr: "href",
        filters: [
          (query: string) => {
            // match '/users/{name}' where {name} can be followed by a '/' or end of string
            const queryMatch = query.match(/users\/([^/]+)(?:\/|$)/);
            return queryMatch && queryMatch.length >= 2 ? queryMatch[1] : "";
          },
        ],
      },
      // "/users/$user.name$"
      id: {
        selector: [
          ...userInfoTrans.id.map((x) => `dt:contains('${x}') + dd`),
          ...userInfoTrans.id.map((x) => `td:contains('${x}') + td`),
        ],
        filters: [(query: string) => parseInt(query || "0")],
      },
      uploaded: {
        selector: ["li.ratio-bar__uploaded a:has( > i.fa-arrow-up)", "span:has( > i.fa-arrow-up)"],
        filters: [{ name: "parseSize" }],
      },
      downloaded: {
        selector: ["li.ratio-bar__downloaded a:has( > i.fa-arrow-down)", "span:has( > i.fa-arrow-down)"],
        filters: [{ name: "parseSize" }],
      },
      ratio: {
        selector: [
          ...userInfoTrans.ratio.map((x) => `dt:contains('${x}') + dd`),
          ...userInfoTrans.ratio.map((x) => `td:contains('${x}') + td`),
          "li.ratio-bar__ratio a:has( > i.fa-sync-alt)",
          "span:has( > i.fa-sync-alt)",
        ],
        filters: [{ name: "parseNumber" }],
      },
      trueRatio: {
        selector: [
          ...userInfoTrans.trueRatio.map((x) => `dt:contains('${x}') + dd`),
          ...userInfoTrans.trueRatio.map((x) => `td:contains('${x}') + td`),
        ],
        filters: [{ name: "parseNumber" }],
      },
      bonus: {
        selector: ["li.ratio-bar__points a:has( > i.fa-coins)", "span:has( > i.fa-coins)"],
        filters: [{ name: "parseNumber" }],
      },
      seeding: {
        selector: ["li.ratio-bar__seeding a:has( > i.fa-upload)", "span:has( > i.fa-upload)"],
        filters: [{ name: "parseNumber" }],
      },
      leeching: {
        selector: ["li.ratio-bar__leeching a:has( > i.fa-download)", "span:has( > i.fa-download)"],
        filters: [{ name: "parseNumber" }],
      },
      seedingSize: {
        // table.table-condensed:first
        selector: [
          ...userInfoTrans.seedingSize.map((x) => `dt:contains('${x}') + dd`),
          ...userInfoTrans.seedingSize.map((x) => `td:contains('${x}') + td`),
        ],
        filters: [{ name: "parseSize" }],
      },
      averageSeedingTime: {
        // table.table-condensed:first
        selector: [
          ...userInfoTrans.averageSeedingTime.map((x) => `dt:contains('${x}') + dd`),
          ...userInfoTrans.averageSeedingTime.map((x) => `td:contains('${x}') + dd span.badge-user`),
        ],
        filters: [{ name: "parseDuration" }],
      },
      levelName: {
        selector: ["div.content span.badge-user", "a.user-tag__link[title]"],
        elementProcess: (el: HTMLInputElement) => {
          return el.getAttribute("title") || el.textContent;
        },
      },
      messageCount: {
        text: 0,
        selector: [
          'a[href*="/mail"] .point, a[href*="/notifications"] .point, ul.top-nav__icon-bar circle, a.top-nav--right__icon-link[href*="/conversations"] span.notification-dot',
        ],
        elementProcess: () => 11, // 并不能直接知道还有多少个消息未读，所以置为11，会直接出线红点而不是具体数字
      },
      uploads: {
        selector: ["dl.key-value:has(a[href*='/uploads'])", ".badge-user .fa-upload + span"],
        elementProcess: (el: Element) => {
          if (!el.querySelector("a[href*='/uploads']")) {
            return undefined;
          }
          let count = 0;
          el.querySelectorAll("dt:has(a[href*='/uploads']) + dd").forEach((e) => {
            count += Number(e.textContent.trim());
          });
          return count;
        },
        switchFilters: {
          ".badge-user .fa-upload + span": [{ name: "parseNumber" }],
        },
      },
      joinTime: {
        selector: [
          "time.profile__registration",
          ...userInfoTrans.joinTime.map((x) => `div.content h4:contains('${x}')`),
        ],
        filters: [
          (query: string) => {
            query = query.replace(RegExp(userInfoTrans.joinTime.join("|")), "");
            query = query.replace(/^:+/g, "").trim();
            return parseValidTimeString(query, ["MMM dd yyyy, HH:mm:ss", "MMM dd yyyy", "yyyy-MM-dd"]);
          },
        ],
      },
      lastAccessAt: {
        selector: [
          ...userInfoTrans.lastAccessAt.map((x) => `dt:contains('${x}') + dd time`),
          ...userInfoTrans.lastAccessAt.map((x) => `td:contains('${x}') + td`),
        ],
        elementProcess: (el: Element) => {
          const dateStr = el.getAttribute("title") ?? el.getAttribute("datetime");
          return parseValidTimeString(dateStr || el.textContent.split("(")[0]);
        },
      },
      invites: {
        selector: [
          ...userInfoTrans.invites.map((x) => `dt:contains('${x}'):last + dd`),
          ...userInfoTrans.invites.map((x) => `td:contains('${x}'):last + td`),
        ],
        filters: [{ name: "parseNumber" }],
      },
      // '/users/$user.name$/earnings'
      bonusPerHour: {
        selector: [".panelV2 dl.key-value dd:nth(2)"],
        filters: [{ name: "parseNumber" }],
      },
    },
  },
};

export default class Unit3D extends PrivateSite {
  /**
   * UNIT3D 的 `/api/` 路由挂在 Laravel `auth:api` 下，需要个人 API Key（Bearer）。
   * 仅对 `/api/` 请求附带凭据（不向 HTML 页面或下载跳转泄露），并按
   * `userInputSettingMeta` 中 API Key 字段（`token` / `apikey` / `apiKey`）的 `required`
   * 决定缺失时是抛 `NoUserInputError` 还是跳过（供 `concertos` 这类 HTML 回退站使用）。
   */
  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    const headers = axiosConfig.headers as Record<string, unknown> | undefined;
    // 若站点自定义类已自行注入认证头（如 huno 的 X-Api-Token），不覆盖也不重复附带 Bearer。
    const hasCustomAuth =
      !!headers && Object.keys(headers).some((key) => ["authorization", "x-api-token"].includes(key.toLowerCase()));
    if ((axiosConfig.url ?? "").includes("/api/") && !hasCustomAuth) {
      const keySetting = this.metadata.userInputSettingMeta?.find((item) =>
        (["token", "apikey", "apiKey"] as string[]).includes(item.name),
      );
      if (keySetting) {
        const apiKey = String(this.userConfig.inputSetting?.[keySetting.name] ?? "").trim();
        if (!apiKey) {
          if (keySetting.required) {
            throw new NoUserInputError(keySetting.label || "API Key");
          }
        } else {
          axiosConfig.headers = {
            ...axiosConfig.headers,
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
            origin: this.url,
          };
        }
      }
    }

    return super.request<T>(axiosConfig, checkLogin);
  }

  // 可能会出现匹配到多个优惠 tag 的情况（比如站免），二次处理以只保留最高优惠类型 tag
  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: Element | Document | object,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    const torrents = super.parseTorrentRowForTags(torrent, row, searchConfig);

    // 同一行可能同时命中多个优惠图标，只保留最强的一个。
    // 数值是「免费比例」（越大越优惠）：Free = 100% 免费，标签 "25%" = 按 25% 计费 = 75% 免费。
    const discountType: Record<string, number> = {
      Free: 100,
      "25%": 75,
      "50%": 50,
      "75%": 25,
    };

    if (Array.isArray(torrents.tags)) {
      let maxDiscountTag: ITorrentTag | undefined;
      let maxValue = -1;

      for (const tag of torrents.tags) {
        const value = discountType[tag.name];
        if (value !== undefined && value > maxValue) {
          maxValue = value;
          maxDiscountTag = tag;
        }
      }

      if (maxDiscountTag) {
        torrents.tags = torrents.tags.filter((tag) => {
          const isDiscount = tag.name in discountType;
          return !isDiscount || tag.name === maxDiscountTag.name;
        });
      }
    }

    return torrents;
  }

  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    let flushUserInfo: IUserInfo = {
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
    };

    if (!this.allowQueryUserInfo) {
      flushUserInfo.status = EResultParseStatus.passParse;
      return flushUserInfo;
    }

    // 对 Unit3D，如果定义了 process，则按照 AbstractPrivateSite 的方式处理
    if (Array.isArray(this.metadata.userInfo?.process)) {
      return await super.getUserInfoResult(lastUserInfo);
    }

    // 否则直接使用 Unit3D 的方式获取用户信息
    try {
      let userName: string;
      if (lastUserInfo !== null && lastUserInfo.name) {
        userName = lastUserInfo.name as string;
      } else {
        // 如果没有 id 信息，则访问一次 index.php
        userName = await this.getUserNameFromSite();
      }
      flushUserInfo.name = userName;

      // 导入基本 Details 页面获取到的用户信息
      flushUserInfo = toMerged(flushUserInfo, await this.getUserInfoFromDetailsPage(userName));

      // 如果前面没有获取到用户等级的id，则尝试通过定义的 levelRequirements 来获取
      if (this.metadata.levelRequirements && flushUserInfo.levelName && typeof flushUserInfo.levelId === "undefined") {
        flushUserInfo.levelId = this.guessUserLevelId(flushUserInfo as IUserInfo);
      }

      flushUserInfo.bonusPerHour = await this.getUserBonusPerHour(userName);

      flushUserInfo.status = EResultParseStatus.success;
    } catch (e) {
      flushUserInfo.status = EResultParseStatus.parseError;

      if (e instanceof NeedLoginError) {
        flushUserInfo.status = EResultParseStatus.needLogin;
      } else if (e instanceof NoUserInputError) {
        flushUserInfo.status = EResultParseStatus.noUserInput;
      }
    }

    return flushUserInfo;
  }

  protected async getUserNameFromSite(): Promise<string> {
    await this.sleepAction(this.metadata.userInfo?.requestDelay);

    const { data: indexDocument } = await this.request<Document>(
      {
        url: "/",
        responseType: "document",
      },
      true,
    );
    return this.getFieldData(
      indexDocument,
      // eslint-disable-next-line @typescript-eslint/no-non-null-asserted-optional-chain
      this.metadata.userInfo?.selectors?.name!,
    );
  }

  protected async getUserInfoFromDetailsPage(userName: string): Promise<Partial<IUserInfo>> {
    await this.sleepAction(this.metadata.userInfo?.requestDelay);

    const { data: userDetailDocument } = await this.request<Document>({
      url: urlJoin("/users", userName),
      responseType: "document",
    });

    return this.getFieldsData(
      userDetailDocument,
      this.metadata.userInfo!.selectors!,
      Object.keys(omit(this.metadata.userInfo!.selectors!, ["name"])),
    ) as Partial<IUserInfo>;
  }

  protected async getUserBonusPerHour(name: string): Promise<number> {
    const { data: document } = await this.request<Document>(
      {
        url: `/users/${name}/earnings`,
        responseType: "document",
      },
      true,
    );
    return this.getFieldData(document, this.metadata.userInfo!.selectors!.bonusPerHour!);
  }

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    const downloadLink = await super.getTorrentDownloadLink(torrent);
    if (downloadLink && !downloadLink.includes("/download/") && downloadLink.includes("/torrents/")) {
      const mockRequestConfig = torrent.url?.startsWith("http") ? { url: torrent.url } : { baseURL: this.url };
      return this.fixLink(`/torrents/download/${torrent.id}`, mockRequestConfig);
    }

    return downloadLink;
  }
}

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/vultu.yml
 * @YataDefinitions https://github.com/Yata-Dash/Yata-Dash/blob/main/defs/trackers/vultu.json
 *
 * vultu（VLT）—— 巴西私有综合 PT 站（MOVIES / TV / ANIME / GAMES / MUSIC）。
 *
 * 搜索走 Torznab XML `/torznab/api`（Jackett `vultu.yml`）：`apikey` 是站内
 * Configurações → Feed e Torznab（/configuracoes/feed）生成的 chave do feed（**不是 passkey**），
 * 响应为标准 `<rss><channel><item>`，字段取自 Jackett 的 selectors / inputs。
 *
 * 用户信息走 Yata 定义的 API-only 端点 `GET /api/v1/me`（`Authorization: Bearer <统计 Key>`）：
 *  `apikey` 与统计 Key（Configurações → API 的 chave de estatísticas）是两把不同的 Key。
 * 字段从 Yata `api.field_map`：`uploadedEarned` 是剔除购买上传的真实上传（→ trueUploaded），
 * `seedtimeSeconds` 是累计做种秒数（→ seedingTime），`gold` → bonus，`hitAndRuns` → hnrUnsatisfied；
 * 分享率由 uploaded/downloaded 字节数计算（`ratio_from_bytes: true`），等级 raw `PowerUser` 映射为 Member。
 * 站点为 API-only（Yata Staff 2026-12-21 批准，`scrape.disable_scraping: true`），不抓 HTML。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import PrivateSite from "../schemas/AbstractPrivateSite.ts";
import { parseTorznabSize, torznabCategoryName } from "../schemas/Torznab.ts";
import { NoUserInputError, type ISearchCategoryOptions, type ISiteMetadata } from "../types";

const CATEGORIES: ISearchCategoryOptions[] = [
  { name: "Movies", value: 2000 },
  { name: "Movies/SD", value: 2030 },
  { name: "Movies/HD", value: 2040 },
  { name: "Movies/UHD", value: 2045 },
  { name: "Audio", value: 3000 },
  { name: "PC", value: 4000 },
  { name: "PC/Games", value: 4050 },
  { name: "TV", value: 5000 },
  { name: "TV/SD", value: 5030 },
  { name: "TV/HD", value: 5040 },
  { name: "TV/UHD", value: 5045 },
  { name: "TV/Anime", value: 5070 },
];

const categoryName = torznabCategoryName(CATEGORIES);

const CLASS_MAP: Record<string, string> = {
  Leech: "Leech",
  User: "User",
  PowerUser: "Member",
  Elite: "Elite",
  Veteran: "Veteran",
  Legend: "Legend",
  Immortal: "Immortal",
};

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "pt-BR",

  id: "vultu",
  name: "vultu",
  aka: ["VLT"],
  description: "vultu is a BRAZILIAN Private Torrent Tracker for MOVIES / TV / ANIME / GAMES / MUSIC",
  tags: ["影视", "动漫", "游戏", "音乐"],

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["https://vultu.org/"],

  // Jackett requestDelay: 0.6（秒，120 req/min）
  requestDelay: 600,

  userInputSettingMeta: [
    {
      name: "apikey",
      label: "Feed Key",
      hint: "在站点 Configurações → Feed e Torznab（https://vultu.org/configuracoes/feed）生成 chave do feed，仅用于 Torznab 搜索；不要填 passkey",
      required: true,
    },
    {
      name: "statsKey",
      label: "Stats Key",
      hint: "在站点 Configurações → API 获取 chave de estatísticas，仅用于 /api/v1/me 用户信息；不是 API token",
      required: true,
    },
  ],

  category: [
    {
      name: "分类",
      key: "cat",
      options: CATEGORIES,
      cross: { mode: "comma" }, // Jackett: cat = join(Categories, ",")
    },
    {
      name: "免费",
      key: "tag",
      options: [{ name: "Freeleech", value: "freeleech" }],
    },
  ],

  search: {
    keywordPath: "params.q",
    requestConfig: {
      url: "/torznab/api",
      responseType: "document", // torznab XML feed
      params: {
        t: "search",
        limit: 100,
      },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ keywords, requestConfig }) => {
          requestConfig!.params ??= {};
          requestConfig!.params.t = "movie";
          requestConfig!.params.imdbid = keywords;
          delete requestConfig!.params.q;
          return requestConfig!;
        },
      },
      tmdb: {
        requestConfigTransformer: ({ keywords, requestConfig }) => {
          requestConfig!.params ??= {};
          requestConfig!.params.t = "movie";
          requestConfig!.params.tmdbid = keywords;
          delete requestConfig!.params.q;
          return requestConfig!;
        },
      },
    },
    selectors: {
      rows: { selector: "rss > channel > item" },
      // feed 的 <torznab:attr name="infohash"> 作为 id / infoHash
      id: { selector: "[name=infohash]", attr: "value" },
      infoHash: {
        selector: "[name=infohash]",
        attr: "value",
        filters: [
          (value: string) =>
            String(value ?? "")
              .trim()
              .toLowerCase(),
        ],
      },
      title: { selector: "title" },
      // Jackett: details = <comments>；guid / link 作为兜底
      url: { selector: ["comments", "guid", "link"] },
      link: { selector: "enclosure", attr: "url" },
      time: {
        selector: "pubDate",
        // Tue, 22 Dec 2026 22:10:37 GMT → RFC 2822 可解析的 +0000
        filters: [(raw: string) => String(raw ?? "").replace("GMT", "+0000"), { name: "parseTime" }],
      },
      size: {
        selector: ["size", "[name=size]"],
        elementProcess: (el: Element) => el.getAttribute("value") ?? el.textContent ?? "",
        filters: [parseTorznabSize],
      },
      seeders: { selector: "[name=seeders]", attr: "value", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "[name=leechers]", attr: "value", filters: [{ name: "parseNumber" }] },
      completed: { selector: "[name=grabs]", attr: "value", filters: [{ name: "parseNumber" }] },
      comments: { selector: "[name=comments]", attr: "value" },
      category: {
        selector: ":self",
        elementProcess: (el: Element) => {
          const values = Array.from(el.querySelectorAll('[name="category"]'))
            .map((node) => node.getAttribute("value") ?? "")
            .filter(Boolean);
          const parent = values[0] ?? "";
          const sub = values[1] ?? "";
          // Jackett: category_sub 优先（排除站内自有分类 100000+ 与 5070），否则取 parent
          const chosen = sub && !sub.startsWith("100") && sub !== "5070" ? sub : parent;
          return chosen ? categoryName(chosen) : "";
        },
      },
      downloadVolumeFactor: {
        selector: "[name=downloadvolumefactor]",
        attr: "value",
        filters: [{ name: "parseNumber" }],
      },
      uploadVolumeFactor: {
        selector: "[name=uploadvolumefactor]",
        attr: "value",
        filters: [{ name: "parseNumber" }],
      },
      ext_imdb: {
        selector: ["[name=imdbid]", "[name=imdb]"],
        attr: "value",
        filters: [{ name: "extImdbId" }],
      },
      ext_tmdb: { selector: "[name=tmdbid]", attr: "value" },
    },
  },

  // 用户信息走 /api/v1/me（Bearer Stats Key）；字段映射取自 Yata vultu.json
  userInfo: {
    process: [
      {
        requestConfig: { url: "/api/v1/me", responseType: "json" },
        selectors: {
          name: { selector: "username" },
          levelName: { selector: "class", filters: [(value: string) => CLASS_MAP[value] ?? value] },
          joinTime: { selector: "joinedAt", filters: [{ name: "parseTime" }] },
          uploaded: { selector: "uploaded", filters: [{ name: "parseSize" }] },
          downloaded: { selector: "downloaded", filters: [{ name: "parseSize" }] },
          trueUploaded: { selector: "uploadedEarned", filters: [{ name: "parseSize" }] },
          seedingSize: { selector: "seedSize", filters: [{ name: "parseSize" }] },
          seeding: { selector: "seeding", filters: [{ name: "parseNumber" }] },
          leeching: { selector: "leeching", filters: [{ name: "parseNumber" }] },
          seedingTime: { selector: "seedtimeSeconds", filters: [{ name: "parseNumber" }] },
          bonus: { selector: "gold", filters: [{ name: "parseNumber" }] },
          hnrUnsatisfied: { selector: "hitAndRuns", filters: [{ name: "parseNumber" }] },
          uploads: { selector: "uploads", filters: [{ name: "parseNumber" }] },
          invites: { selector: "invites", filters: [{ name: "parseNumber" }] },
          ratio: {
            selector: ":self",
            filters: [
              (data: any) => {
                const uploaded = Number(data?.uploaded ?? 0);
                const downloaded = Number(data?.downloaded ?? 0);
                return downloaded > 0 ? uploaded / downloaded : uploaded > 0 ? Number.POSITIVE_INFINITY : 0;
              },
            ],
          },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 0,
      name: "Leech",
      privilege: "分享率低于 0.4 且下载量达到 10 GiB 持续 14 天的降级状态；分享率恢复后回到 User",
    },
    { id: 1, name: "User" },
    {
      id: 2,
      name: "Member",
      interval: "P28D",
      trueUploaded: "1TiB",
      seedingTime: "P30D",
      ratio: 1.0,
    },
    {
      id: 3,
      name: "Elite",
      interval: "P84D",
      trueUploaded: "5TiB",
      seedingTime: "P365D",
      ratio: 1.0,
    },
    {
      id: 4,
      name: "Veteran",
      interval: "P182D",
      trueUploaded: "25TiB",
      seedingTime: "P1825D",
      ratio: 1.0,
    },
    {
      id: 5,
      name: "Legend",
      interval: "P273D",
      trueUploaded: "75TiB",
      seedingTime: "P3650D",
      ratio: 1.0,
      privilege: "每月邀请余额补足至 1",
    },
    {
      id: 6,
      name: "Immortal",
      interval: "P365D",
      trueUploaded: "150TiB",
      seedingTime: "P7300D",
      ratio: 1.0,
      privilege: "每月邀请余额补足至 1",
    },
  ],
};

export default class Vultu extends PrivateSite {
  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    const url = `${axiosConfig.url ?? ""}`;

    if (url.includes("/torznab/api")) {
      const apikey = this.userConfig.inputSetting?.apikey?.trim();
      if (!apikey) {
        throw new NoUserInputError("Feed Key");
      }
      axiosConfig.params = { ...axiosConfig.params, apikey };
    } else if (url.includes("/api/v1/me")) {
      const statsKey = this.userConfig.inputSetting?.statsKey?.trim();
      if (!statsKey) {
        throw new NoUserInputError("Stats Key");
      }
      axiosConfig.headers = {
        ...axiosConfig.headers,
        Authorization: `Bearer ${statsKey}`,
        Accept: "application/json",
      };
    }

    return super.request<T>(axiosConfig, checkLogin);
  }
}

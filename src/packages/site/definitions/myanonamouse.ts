/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/MyAnonamouse.cs
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/myanonamouse.net/config.json
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import { type IElementQuery, type ISiteMetadata, NoUserInputError } from "../types";
import AbstractPrivateSite from "../schemas/AbstractPrivateSite.ts";
import { parseSizeString } from "../utils/filesize.ts";

const categoryOptions = [
  { name: "AudioBooks - Action/Adventure", value: 39 },
  { name: "AudioBooks - Art", value: 49 },
  { name: "AudioBooks - Biographical", value: 50 },
  { name: "AudioBooks - Business", value: 83 },
  { name: "AudioBooks - Computer/Internet", value: 51 },
  { name: "AudioBooks - Crafts", value: 97 },
  { name: "AudioBooks - Crime/Thriller", value: 40 },
  { name: "AudioBooks - Fantasy", value: 41 },
  { name: "AudioBooks - Food", value: 106 },
  { name: "AudioBooks - General Fiction", value: 42 },
  { name: "AudioBooks - General Non-Fic", value: 52 },
  { name: "AudioBooks - Historical Fiction", value: 98 },
  { name: "AudioBooks - History", value: 54 },
  { name: "AudioBooks - Home/Garden", value: 55 },
  { name: "AudioBooks - Horror", value: 43 },
  { name: "AudioBooks - Humor", value: 99 },
  { name: "AudioBooks - Instructional", value: 84 },
  { name: "AudioBooks - Juvenile", value: 44 },
  { name: "AudioBooks - Language", value: 56 },
  { name: "AudioBooks - Literary Classics", value: 45 },
  { name: "AudioBooks - Math/Science/Tech", value: 57 },
  { name: "AudioBooks - Medical", value: 85 },
  { name: "AudioBooks - Mystery", value: 87 },
  { name: "AudioBooks - Nature", value: 119 },
  { name: "AudioBooks - Philosophy", value: 88 },
  { name: "AudioBooks - Pol/Soc/Relig", value: 58 },
  { name: "AudioBooks - Recreation", value: 59 },
  { name: "AudioBooks - Romance", value: 46 },
  { name: "AudioBooks - Science Fiction", value: 47 },
  { name: "AudioBooks - Self-Help", value: 53 },
  { name: "AudioBooks - Travel/Adventure", value: 89 },
  { name: "AudioBooks - True Crime", value: 100 },
  { name: "AudioBooks - Urban Fantasy", value: 108 },
  { name: "AudioBooks - Western", value: 48 },
  { name: "AudioBooks - Young Adult", value: 111 },
  { name: "E-Books - Action/Adventure", value: 60 },
  { name: "E-Books - Art", value: 71 },
  { name: "E-Books - Biographical", value: 72 },
  { name: "E-Books - Business", value: 90 },
  { name: "E-Books - Comics/Graphic novels", value: 61 },
  { name: "E-Books - Computer/Internet", value: 73 },
  { name: "E-Books - Crafts", value: 101 },
  { name: "E-Books - Crime/Thriller", value: 62 },
  { name: "E-Books - Fantasy", value: 63 },
  { name: "E-Books - Food", value: 107 },
  { name: "E-Books - General Fiction", value: 64 },
  { name: "E-Books - General Non-Fiction", value: 74 },
  { name: "E-Books - Historical Fiction", value: 102 },
  { name: "E-Books - History", value: 76 },
  { name: "E-Books - Home/Garden", value: 77 },
  { name: "E-Books - Horror", value: 65 },
  { name: "E-Books - Humor", value: 103 },
  { name: "E-Books - Illusion/Magic", value: 115 },
  { name: "E-Books - Instructional", value: 91 },
  { name: "E-Books - Juvenile", value: 66 },
  { name: "E-Books - Language", value: 78 },
  { name: "E-Books - Literary Classics", value: 67 },
  { name: "E-Books - Magazines/Newspapers", value: 79 },
  { name: "E-Books - Math/Science/Tech", value: 80 },
  { name: "E-Books - Medical", value: 92 },
  { name: "E-Books - Mixed Collections", value: 118 },
  { name: "E-Books - Mystery", value: 94 },
  { name: "E-Books - Nature", value: 120 },
  { name: "E-Books - Philosophy", value: 95 },
  { name: "E-Books - Pol/Soc/Relig", value: 81 },
  { name: "E-Books - Recreation", value: 82 },
  { name: "E-Books - Romance", value: 68 },
  { name: "E-Books - Science Fiction", value: 69 },
  { name: "E-Books - Self-Help", value: 75 },
  { name: "E-Books - Travel/Adventure", value: 96 },
  { name: "E-Books - True Crime", value: 104 },
  { name: "E-Books - Urban Fantasy", value: 109 },
  { name: "E-Books - Western", value: 70 },
  { name: "E-Books - Young Adult", value: 112 },
  { name: "Musicology - Guitar/Bass Tabs", value: 19 },
  { name: "Musicology - Individual Sheet", value: 20 },
  { name: "Musicology - Individual Sheet MP3", value: 24 },
  { name: "Musicology - Instructional Book with Video", value: 126 },
  { name: "Musicology - Instructional Media - Music", value: 22 },
  { name: "Musicology - Lick Library - LTP/Jam With", value: 113 },
  { name: "Musicology - Lick Library - Techniques/QL", value: 114 },
  { name: "Musicology - Music - Complete Editions", value: 17 },
  { name: "Musicology - Music Book", value: 26 },
  { name: "Musicology - Music Book MP3", value: 27 },
  { name: "Musicology - Sheet Collection", value: 30 },
  { name: "Musicology - Sheet Collection MP3", value: 31 },
  { name: "Radio - Comedy", value: 127 },
  { name: "Radio - Drama", value: 130 },
  { name: "Radio - Factual/Documentary", value: 128 },
  { name: "Radio - Reading", value: 132 },
];

const commonDocumentSelectors = {
  id: { selector: "a[href*='/t/']", attr: "href", filters: [{ name: "parseNumber" }] },
  title: { selector: "a.torTitle" },
  url: { selector: "a.torTitle", attr: "href" },
  link: { selector: "a.directDownload", attr: "href" },
} satisfies Record<string, IElementQuery>;

// 做种中种子的所有类型
const seedingKeys = ["seedUnsat", "seedHnr", "sSat", "upAct"] as const;

// 已上传种子的所有类型
const uploadKeys = ["upAct", "upInact"] as const;

// @see https://www.myanonamouse.net/api/list.php
// MAM 规则 1.7 要求自动化仅使用 API 文档中列出的接口，并用 Preferences -> Security 生成的 mam_id 会话认证；
// 因此这里只调用 /jsonLoad.php 与 /tor/js/loadSearchJSONbasic.php，不再抓取 HTML 页面。
const getSnatchSummary = (loadResp: any): Record<string, any> => {
  const summary = loadResp?.snatch_summary;
  return summary && typeof summary === "object" ? summary : (loadResp ?? {});
};

const sumSnatchField = (loadResp: any, keys: readonly string[], field: "count" | "size"): number => {
  const summary = getSnatchSummary(loadResp);
  return keys.reduce((sum, key) => {
    const value = Number(summary?.[key]?.[field] ?? 0);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
};

const parseMamBytes = (value: unknown): number => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const text = String(value ?? "").trim();
  if (!text) return 0;
  if (/^-?\d+$/.test(text)) return parseInt(text, 10);
  return parseSizeString(text);
};

const parseMamRatio = (value: unknown): number => {
  if (typeof value === "number") return Number.isFinite(value) ? value : -1;
  const text = String(value ?? "").trim();
  if (/inf|∞/i.test(text)) return -1;
  const match = text.replace(/,/g, "").match(/-?[\d.]+/);
  return match ? parseFloat(match[0]) : 0;
};

const sumNotifs = (notifs: unknown): number => {
  if (!notifs || typeof notifs !== "object") return 0;
  return Object.values(notifs as Record<string, unknown>).reduce<number>((sum, value) => {
    const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : 0;
    return sum + (Number.isFinite(num) ? num : 0);
  }, 0);
};

export const siteMetadata: ISiteMetadata = {
  id: "myanonamouse",
  version: 1,
  lang: "en-US",
  name: "MyAnonamouse",
  aka: ["MAM"],
  description: "Friendliness, Warmth and Sharing",
  tags: ["电子书", "有声书"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["uggcf://jjj.zlnabanzbhfr.arg/"],

  userInputSettingMeta: [
    {
      name: "mam_id",
      label: "API 会话 mam_id",
      hint: "站点要求自动化仅使用官方 API 并通过 mam_id 会话认证：在 Preferences → Security 新建 IP/ASN 锁定的 API 会话，复制 Cookie 中 mam_id 的值（或整段 Cookie）粘贴到这里；普通浏览器登录态不能用于 API。会话会定期轮换，失效后需重新生成。",
      required: true,
    },
  ],

  category: [
    {
      name: "主类别",
      key: "tor[main_cat]",
      options: [
        { name: "Audiobooks", value: 13 },
        { name: "E-Books", value: 14 },
        { name: "Musicology", value: 15 },
        { name: "Radio", value: 16 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "子类别",
      key: "tor[cat]",
      options: categoryOptions,
      cross: { mode: "brackets" },
    },
    {
      name: "种子类型",
      key: "tor[searchType]",
      options: [
        { name: "活种", value: "active" },
        { name: "死种", value: "inactive" },
        { name: "免费（含 VIP）", value: "fl-VIP" },
        { name: "免费（不含 VIP）", value: "fl" },
        { name: "VIP", value: "VIP" },
        { name: "非 VIP", value: "nVIP" },
      ],
    },
  ],

  search: {
    keywordPath: "params.tor[text]",
    requestConfig: {
      url: "/tor/js/loadSearchJSONbasic.php",
      responseType: "json",
      params: {
        "tor[srchIn][title]": true,
        "tor[srchIn][author]": true,
        "tor[srchIn][narrator]": true,
        "tor[searchIn]": "torrents",
      },
    },
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      rows: { selector: "data" },
      id: { selector: "id" },
      // API 文档字段为 title，实际示例与旧版响应里是 name；数字标题（如 1984）也需转成字符串
      title: { selector: ["title", "name"], filters: [(value: unknown) => String(value ?? "").trim()] },
      subTitle: { selector: "tags" },
      url: { selector: "id", filters: [{ name: "prepend", args: ["/t/"] }] },
      link: { selector: "id", filters: [{ name: "prepend", args: ["/tor/download.php?tid="] }] },
      time: { selector: "added" },
      size: { selector: "size" },
      author: { selector: "owner_name" },
      category: { selector: "catname" },
      seeders: { selector: "seeders" },
      leechers: { selector: "leechers" },
      completed: { selector: "times_completed" },
      comments: { selector: "comments" },
      tags: [
        {
          name: "Free",
          selector: "free",
          color: "blue",
        },
        {
          name: "VIP",
          selector: "fl_vip",
          color: "yellow",
        },
        {
          name: "H&R",
          selector: "id", // 一个一定会出现的字段，这里用于添加 HR tag
          color: "red",
        },
      ],
    },
  },

  list: [
    {
      urlPattern: [/\/tor\/browse\.php(\?.*)?$/],
      mergeSearchSelectors: false,
      selectors: {
        rows: { selector: "tr[id]" },
        ...commonDocumentSelectors,
      },
    },
    {
      urlPattern: [/\/stats\/top10Tor\.php(\?.*)?$/],
      mergeSearchSelectors: false,
      selectors: {
        rows: { selector: "table.newTorTable > tbody > tr" },
        ...commonDocumentSelectors,
      },
    },
  ],

  detail: {
    urlPattern: [/\/t\/\d+(\?.*)?$/],
    selectors: {
      id: { selector: "input[name=tid]", attr: "value" },
      title: { selector: ".TorrentTitle" },
      link: { selector: "a.torFormButton", attr: "href" },
    },
  },

  userInfo: {
    // /jsonLoad.php 只可靠地提供这些基础字段；不再抓取 HTML 资料页（id/name 可跨请求复用）
    pickLast: ["id", "name"],
    process: [
      {
        requestConfig: { url: "/jsonLoad.php?snatch_summary&notif", responseType: "json" },
        selectors: {
          id: { selector: "uid" },
          name: { selector: "username" },
          levelName: { selector: "classname" },
          uploaded: { selector: ["uploaded_bytes", "uploaded"], filters: [parseMamBytes] },
          downloaded: { selector: ["downloaded_bytes", "downloaded"], filters: [parseMamBytes] },
          ratio: { selector: "ratio", filters: [parseMamRatio] },
          bonus: { selector: "seedbonus", filters: [{ name: "parseNumber" }] },
          messageCount: { selector: "notifs", filters: [sumNotifs], text: 0 },
          seeding: {
            selector: ":self",
            filters: [(loadResp: any) => sumSnatchField(loadResp, seedingKeys, "count")],
          },
          seedingSize: {
            selector: ":self",
            filters: [(loadResp: any) => sumSnatchField(loadResp, seedingKeys, "size")],
          },
          uploads: {
            selector: ":self",
            filters: [(loadResp: any) => sumSnatchField(loadResp, uploadKeys, "count")],
          },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 1,
      name: "Mouse",
    },
    {
      id: 2,
      name: "User",
      ratio: 1.0,
      privilege: "Receive 1 request per month; Can have 50 unsatisfied torrents at maximum",
    },
    {
      id: 3,
      name: "Power User",
      ratio: 2,
      uploaded: "25GB",
      interval: "P4W",
      privilege: "Receive 2 requests per month; Can have 100 unsatisfied torrents at maximum",
    },
    {
      id: 4,
      name: "VIP",
      groupType: "vip",
      privilege: "Receive 4 requests per month; Can have 150 unsatisfied torrents at maximum",
    },
  ],
};

export default class MyAnonamouse extends AbstractPrivateSite {
  private get mamId(): string {
    let value = String(this.userConfig.inputSetting?.mam_id ?? "").trim();
    // 容忍粘贴整段 Cookie（含 mam_id= 前缀或 Cookie: 头）
    value = value.replace(/^cookie:\s*/i, "");
    const cookieMatch = value.match(/(?:^|;\s*)mam_id=([^;]+)/i);
    if (cookieMatch) value = cookieMatch[1].trim();
    return value.replace(/^["']|["']$/g, "");
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    const mamId = this.mamId;
    if (!mamId) {
      throw new NoUserInputError("mam_id");
    }
    // Cookie 是浏览器禁用头，由 extends/axios/replaceUnsafeHeader.ts 经 declarativeNetRequest 注入
    axiosConfig.headers = { ...axiosConfig.headers, cookie: `mam_id=${mamId}` };
    return super.request<T>(axiosConfig, checkLogin);
  }

  protected override loggedCheck(raw: AxiosResponse): boolean {
    if (raw.status === 401 || raw.status === 403) {
      throw new NoUserInputError("mam_id（无效、已过期，或当前网络不在该会话允许的 IP/ASN 内）");
    }
    const data: any = raw.data;
    const apiError = typeof data === "object" && data !== null ? data.error : data;
    if (typeof apiError === "string" && /not signed in|login|session|auth/i.test(apiError)) {
      throw new NoUserInputError(`mam_id（${apiError}）`);
    }
    if (typeof apiError === "string" && apiError && !/^Nothing returned/i.test(apiError)) {
      throw Error(`MyAnonamouse API error: ${apiError}`);
    }
    return super.loggedCheck(raw);
  }
}

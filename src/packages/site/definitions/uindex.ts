/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/uindex.yml
 */
import { type ISiteMetadata } from "../types";

const categoryMap: Record<string, string> = {
  "0": "Other",
  "1": "Movies",
  "2": "TV",
  "3": "Games",
  "4": "Music",
  "5": "Apps",
  "6": "XXX",
  "7": "Anime",
  "8": "Other",
};

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "uindex",
  name: "UIndex",
  description: "UIndex is a Public Torrent Tracker for MOVIES / TV / MUSIC / GENERAL",
  tags: ["综合"],

  type: "public",
  urls: ["https://uindex.org/"],

  category: [
    {
      name: "分类",
      key: "c",
      options: [
        { name: "Movies", value: 1 },
        { name: "TV", value: 2 },
        { name: "Games", value: 3 },
        { name: "Music", value: 4 },
        { name: "Apps", value: 5 },
        { name: "XXX", value: 6 },
        { name: "Anime", value: 7 },
        { name: "Other", value: 8 },
      ],
      cross: false,
    },
  ],

  search: {
    keywordPath: "params.search",
    requestConfig: {
      url: "/search.php",
      responseType: "document",
      params: { c: 0 },
    },
    selectors: {
      // 2026-12-11 站点改版为 UIKit 组件（table.uk-table + uk-* 类名），旧 sr-table / sr-col-* 已全部消失。
      // 下列选择器均已在真实浏览器会话里用 Sizzle（= 运行时引擎）逐条验证：列表 100 行、字段全命中。
      rows: { selector: "table.uk-table tr:has(a.uk-mag[href^='magnet:?xt='])" },
      id: {
        selector: "a.uk-link[href^='/details.php?id=']",
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      title: { selector: "a.uk-link" },
      url: { selector: "a.uk-link", attr: "href" },
      link: { selector: "a.uk-mag", attr: "href" },
      size: { selector: "td.c-size", filters: [{ name: "parseSize" }] },
      // 新版列表页直接给出绝对时间：<time datetime="2025-03-10T23:38Z">1 y</time>（UTC）
      time: {
        selector: "td.c-age time",
        attr: "datetime",
        filters: [(query: string) => Date.parse(String(query)) || 0],
      },
      seeders: { selector: "td.c-seed span.uk-s", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "td.c-leech span.uk-l", filters: [{ name: "parseNumber" }] },
      category: {
        selector: "td.c-cat a.uk-cat",
        filters: [
          (query: string) => {
            const matched = String(query).match(/[?&]c=(\d+)/);
            return matched ? categoryMap[matched[1]] : String(query).trim();
          },
        ],
      },
    },
  },

  detail: {
    urlPattern: ["/details\\.php\\?id=\\d+"],
    selectors: {
      // 详情页同样换为 dt-* 组件；st-seed / st-leech 与 "Size" / "Added" 都在 dl.dt-stats 里。
      title: { selector: "h1.dt-h1" },
      link: { selector: "a#dt-dl", attr: "href" },
      size: { selector: "dl.dt-stats div:contains('Size') dd", filters: [{ name: "parseSize" }] },
      time: {
        selector: "dl.dt-stats div:contains('Added') time",
        attr: "datetime",
        filters: [(query: string) => Date.parse(String(query)) || 0],
      },
      seeders: { selector: "dl.dt-stats .st-seed dd", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "dl.dt-stats .st-leech dd", filters: [{ name: "parseNumber" }] },
      category: { selector: "p.dt-kick a.uk-cat" },
    },
  },
};

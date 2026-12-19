/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/Knaben.cs
 *
 * Knaben —— 公开的 BT 元搜索引擎（聚合 1337x / TPB / Nyaa 等站点的结果）。
 *
 * API（2026-12-16 实测）：`POST https://api.knaben.org/v1`，JSON body：
 *   { order_by, order_direction, from, size, hide_unsafe, search_type?, search_field?, query?, categories? }
 * 响应 `{ hits: [...], total, max_score }`；hit 字段：
 *   title / details / link / magnetUrl / hash / bytes / seeders / peers(leechers) / grabs / date / category.
 * `categories` 是数字 id 数组（如 [6000000]  Anime），`search_type: "100%"` + `search_field: "title"` 开启关键词检索。
 * 注：Jackett 会把 seeders 为 0 的命中也过滤掉；这里不隐藏，留给用户。
 */
import { type ISiteMetadata } from "../types";

const categoryOptions = [
  { name: "Audio", value: 1000000 },
  { name: "Audio / MP3", value: 1001000 },
  { name: "Audio / Lossless", value: 1002000 },
  { name: "Audio / Audiobook", value: 1003000 },
  { name: "TV", value: 2000000 },
  { name: "TV / HD", value: 2001000 },
  { name: "TV / SD", value: 2002000 },
  { name: "TV / UHD", value: 2003000 },
  { name: "TV / Documentary", value: 2004000 },
  { name: "TV / Foreign", value: 2005000 },
  { name: "TV / Sport", value: 2006000 },
  { name: "TV / Cartoon", value: 2007000 },
  { name: "Movies", value: 3000000 },
  { name: "Movies / HD", value: 3001000 },
  { name: "Movies / SD", value: 3002000 },
  { name: "Movies / UHD", value: 3003000 },
  { name: "Movies / DVD", value: 3004000 },
  { name: "Movies / Foreign", value: 3005000 },
  { name: "Movies / Bollywood", value: 3006000 },
  { name: "Movies / 3D", value: 3007000 },
  { name: "PC", value: 4000000 },
  { name: "PC / Games", value: 4001000 },
  { name: "PC / Software", value: 4002000 },
  { name: "PC / Mac", value: 4003000 },
  { name: "PC / Unix", value: 4004000 },
  { name: "XXX", value: 5000000 },
  { name: "Anime", value: 6000000 },
  { name: "Anime / Subbed", value: 6001000 },
  { name: "Anime / Dubbed", value: 6002000 },
  { name: "Anime / Dual audio", value: 6003000 },
  { name: "Anime / Raw", value: 6004000 },
  { name: "Console", value: 7000000 },
  { name: "Mobile", value: 8000000 },
  { name: "Books", value: 9000000 },
  { name: "Books / EBooks", value: 9001000 },
  { name: "Books / Comics", value: 9002000 },
  { name: "Books / Magazines", value: 9003000 },
  { name: "Books / Technical", value: 9004000 },
  { name: "Other", value: 10000000 },
];

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "knaben",
  name: "Knaben",
  aka: ["Knaben.eu"],
  description: "Knaben is a Public torrent meta-search engine",
  tags: ["综合"],

  type: "public",
  urls: ["https://knaben.org/"],
  legacyUrls: ["https://knaben.eu/"],

  category: [
    {
      name: "分类",
      key: "categories",
      keyPath: "data",
      options: categoryOptions,
      cross: { mode: "brackets" },
    },
  ],

  search: {
    keywordPath: "data.query",
    requestConfig: {
      url: "https://api.knaben.org/v1",
      method: "POST",
      responseType: "json",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      data: {
        order_by: "date",
        order_direction: "desc",
        from: 0,
        size: 100,
        hide_unsafe: true,
      },
    },
    requestConfigTransformer: ({ keywords, requestConfig }) => {
      const data = requestConfig!.data as Record<string, any>;
      if (keywords) {
        data.search_type = "100%";
        data.search_field = "title";
      } else {
        delete data.search_type;
        delete data.search_field;
      }
      return requestConfig!;
    },
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      rows: { selector: "hits" },
      id: { selector: ["hash", "id"] },
      infoHash: { selector: "hash" },
      title: { selector: "title" },
      url: { selector: "details" },
      link: { selector: ["magnetUrl", "link"] },
      size: { selector: "bytes" },
      seeders: { selector: "seeders" },
      leechers: { selector: "peers" },
      completed: { selector: "grabs" },
      // date 形如 "2026-12-16T13:38:25+00:00"，带时区偏移
      time: { selector: "date", filters: [{ name: "parseTime" }] },
      category: { selector: "category" },
    },
  },
};

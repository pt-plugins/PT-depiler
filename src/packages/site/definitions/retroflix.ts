/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/retroflix.yml
 *
 * RetroFlix（RFX）—— 私有经典影视综合站（MOVIES / TV / GENERAL）。
 *
 * 2026-12-22 Jackett 将旧的 `RetroFlix.cs`（HTML 抓取）移除并改为 Torznab API，
 * 2026-12-24 恢复 `retroflix.yml`；本定义按最新 yml 迁移到 `schemas/Torznab.ts`。
 * 搜索走 `/rss/torznab/api`，`apikey` 为 Configurações 对应 RSS feeds 页面
 * （https://retroflix.net/feeds）「Connect a client」中的 Torznab API Key。
 * 字段、分类与参数取自 Jackett；本机无有效账号 API Key，未做真机搜索验证。
 */
import { type ISearchCategoryOptions, type ISiteMetadata } from "../types";
import { SchemaMetadata, parseTorznabSize, torznabCategoryName } from "../schemas/Torznab.ts";

// 取自 Jackett retroflix.yml 的 categorymappings（其注释注明来自 torznab?t=caps）
const CATEGORIES: ISearchCategoryOptions[] = [
  { name: "Movies", value: 2000 },
  { name: "Movies/SD", value: 2030 },
  { name: "Movies/HD", value: 2040 },
  { name: "Movies/UHD", value: 2045 },
  { name: "Movies/BluRay", value: 2050 },
  { name: "Movies/DVD", value: 2070 },
  { name: "Audio", value: 3000 },
  { name: "PC", value: 4000 },
  { name: "PC/Mac", value: 4030 },
  { name: "PC/Mobile-Other", value: 4040 },
  { name: "PC/Games", value: 4050 },
  { name: "TV", value: 5000 },
  { name: "TV/SD", value: 5030 },
  { name: "TV/HD", value: 5040 },
  { name: "TV/UHD", value: 5045 },
  { name: "TV/Sport", value: 5060 },
  { name: "TV/Anime", value: 5070 },
  { name: "TV/Documentary", value: 5080 },
  { name: "XXX", value: 6000 },
  { name: "XXX/UHD", value: 6045 },
  { name: "XXX/Pack", value: 6050 },
  { name: "XXX/ImageSet", value: 6060 },
  { name: "XXX/SD", value: 6080 },
  { name: "Books", value: 7000 },
  { name: "Books/EBook", value: 7020 },
  { name: "Other", value: 8000 },
];

const categoryName = torznabCategoryName(CATEGORIES);

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "retroflix",
  name: "RetroFlix",
  aka: ["RF", "RFX"],
  description: "RetroFlix (RFX) is a Private Torrent Tracker for Classic Movies / TV / General Releases",
  tags: ["影视", "综合"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "Torznab",

  urls: ["uggcf://ergebsyvk.arg/", "uggcf://ergebsyvk.pyho/"],

  // Jackett requestDelay: 2.1（秒）
  requestDelay: 2100,

  userInputSettingMeta: [
    {
      name: "apikey",
      label: "API Key",
      hint: "必填。登录 RetroFlix 后在 https://retroflix.net/feeds 的 RSS feeds 页面，从「Connect a client」复制 Torznab API Key（非 passkey）",
      required: true,
    },
  ],

  category: [
    {
      name: "分类",
      key: "cat",
      // Jackett: cat = join(Categories, ",")
      options: CATEGORIES,
      cross: { mode: "comma" },
    },
  ],

  search: {
    ...SchemaMetadata.search,
    requestConfig: {
      ...SchemaMetadata.search.requestConfig,
      url: "/rss/torznab/api",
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
    },
    selectors: {
      ...SchemaMetadata.search.selectors,
      id: { selector: "[name=infohash]", attr: "value" },
      infoHash: { selector: "[name=infohash]", attr: "value" },
      category: {
        selector: "[name=category]",
        attr: "value",
        filters: [categoryName],
      },
      // Jackett 的 size 字段取 RSS <size> 元素（而非 <torznab:attr name="size">）
      size: { selector: "size", filters: [parseTorznabSize] },
      // Jackett 的 leechers 字段取 [name=peers]
      leechers: { selector: "[name=peers]", attr: "value" },
    },
  },
};

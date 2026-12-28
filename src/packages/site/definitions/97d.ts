/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/97d.yml
 *
 * 97D —— 公开的 3X 索引站，搜索走站点自己的 JSON API（不是解析 HTML）：
 *   GET /api/v3/torrents?q=<kw>&c=<cat>&f=<filter>&s=<sort>&o=<dir>&page=<n>
 * 返回 `{ items: [...], meta: { page, per_page, total } }`，条目的 `category` 形如 "2_5"。
 * 2026-12-16 实测：q=test → 13 条；c=2_0 → 75 条（total 1347）；page=2 生效；
 * 多分类 c=2_0,3_0 → HTTP 422（**分类不可多选**）；/download/<id>.torrent 可直下（bencode）。
 *
 * 2026-12-28 站点公告：主域在大陆部分地区受限，新增两个大陆免代理直连入口并置前；旧域移入 legacyUrls。
 *
 * ⚠️ 成人站：urls 必须 rot13，且文件内不得出现本站明文域名（checkSiteDefinition 强制）。
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "97d",
  name: "97D",
  description: "97D is a Public BitTorrent index for 3X Asian and international media",
  tags: ["成人", "XXX"],

  type: "public",
  urls: ["uggcf://pnatfuh02.pp/", "uggcf://thnyr.pp/", "uggcf://97q.bet/"],
  legacyUrls: ["uggcf://97q.org/"],

  category: [
    {
      name: "分类",
      key: "c",
      options: [
        { name: "Real Life", value: "2_0" },
        { name: "Real Life - Japanese Censored", value: "2_2" },
        { name: "Real Life - Japanese Uncensored", value: "2_3" },
        { name: "Real Life - Chinese Subtitled", value: "2_4" },
        { name: "Real Life - Chinese / Domestic", value: "2_5" },
        { name: "Real Life - Western", value: "2_6" },
        { name: "Real Life - Korean / Asian", value: "2_7" },
        { name: "Real Life - VR / 4K", value: "2_8" },
        { name: "Real Life - Photobooks / Pictures", value: "2_1" },
        { name: "Art", value: "1_0" },
        { name: "Art - Anime", value: "1_1" },
        { name: "Art - Manga", value: "1_4" },
        { name: "Art - Doujinshi", value: "1_2" },
        { name: "Art - Games", value: "1_3" },
        { name: "Art - Pictures / Audio", value: "1_5" },
        { name: "AI Generated", value: "3_0" },
        { name: "AI Generated - AI Videos", value: "3_1" },
        { name: "AI Generated - AI Pictures", value: "3_2" },
      ],
      cross: false,
    },
    {
      name: "筛选",
      key: "f",
      options: [
        { name: "全部", value: 0 },
        { name: "不含重制", value: 1 },
        { name: "仅已验证", value: 2 },
      ],
      cross: false,
    },
  ],

  search: {
    keywordPath: "params.q",
    requestConfig: {
      url: "/api/v3/torrents",
      responseType: "json",
      params: { c: "0_0", f: 0, s: "id", o: "desc" },
    },
    selectors: {
      rows: { selector: "items" },
      id: { selector: "id" },
      title: { selector: "name" },
      url: { selector: "id", filters: [{ name: "prepend", args: ["/view/"] }] },
      link: {
        selector: "id",
        filters: [
          { name: "prepend", args: ["/download/"] },
          { name: "append", args: [".torrent"] },
        ],
      },
      size: { selector: "size" },
      // created_at 为 ISO 8601（带 +00:00 偏移），parseTime 会在 date-fns 失败后落回 Date 构造
      time: { selector: "created_at", filters: [{ name: "parseTime" }] },
      seeders: { selector: "seeders" },
      leechers: { selector: "leechers" },
      completed: { selector: "downloads" },
      comments: { selector: "comment_count" },
      category: { selector: "category" },
      tags: [
        { name: "Verified", selector: "trusted", color: "green" },
        { name: "Remake", selector: "remake", color: "orange" },
      ],
    },
  },
};

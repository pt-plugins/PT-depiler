/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/fappaizuri.yml
 */
import { ETorrentStatus, type ISiteMetadata } from "../types";
import { buildCategoryOptionsFromList } from "../utils";

/**
 * Fappaizuri —— 成人向私有 PT 站（HENTAI / JAV / Manga / H-games），引擎为 evolution
 *
 * 检索页、个人页、魔力页与 FAQ 均于 2026-12-28 在登录态下核对（站点已改版，与 Jackett 定义不再一致）：
 *  - 检索页分类参数为单选的 `cat`，旧的 `c{id}=1` 已失效；语言筛选已移除；
 *  - 检索页不再给出下载链接，需要从详情页获取。
 */
const categoryMap: Record<number, string> = {
  5: "JAV",
  6: "Manga",
  7: "H-games",
  8: "Hentai",
  9: "OFFS",
};

export const siteMetadata: ISiteMetadata = {
  id: "fappaizuri",
  version: 1,
  lang: "en-US",
  name: "Fappaizuri",
  description: "Fappaizuri is a Private Torrent Tracker for HENTAI / JAV",
  tags: ["成人", "xxx"],

  type: "private",
  schema: "AbstractPrivateSite",

  // links / legacylinks 取自 Jackett：www 为主域，裸域为旧域
  urls: ["uggcf://jjj.snccnvmhev.zr/"],
  legacyUrls: ["uggcf://snccnvmhev.zr/"],

  category: [
    {
      name: "类别",
      key: "cat",
      options: Object.entries(categoryMap).map(([value, name]) => ({ name, value })),
    },
    {
      name: "活跃度",
      // Jackett: incldead (0 active / 1 incldead / 2 onlydead)
      key: "incldead",
      options: [
        { name: "仅活种", value: "0" },
        { name: "包括断种", value: "1" },
        { name: "仅断种", value: "2" },
      ],
    },
    {
      name: "免费",
      key: "freeleech",
      options: [
        { name: "全部", value: "0" },
        { name: "仅免费", value: "2" },
      ],
    },
    {
      name: "排序",
      // Jackett: sort (id/seeders/size/name) + order (desc/asc)
      key: "sort",
      options: buildCategoryOptionsFromList(["id", "seeders", "size", "name"]),
    },
    {
      name: "排序方向",
      key: "order",
      options: buildCategoryOptionsFromList(["desc", "asc"]),
    },
  ],

  search: {
    requestConfig: {
      url: "/torrents-search.php",
      params: {
        incldead: 1,
        freeleech: 0,
        sort: "id",
        order: "desc",
      },
    },
    keywordPath: "params.search",
    selectors: {
      rows: { selector: "tr.t-row" },
      id: {
        selector: ["a[href^='torrents-details.php?id=']"],
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      title: { selector: ["a[href^='torrents-details.php?id='] > b"] },
      url: {
        selector: ["a[href^='torrents-details.php?id=']"],
        attr: "href",
      },
      // Jackett fields.size: td:nth-child(3)
      size: { selector: ["td:nth-child(3)"], filters: [{ name: "parseSize" }] },
      // Jackett fields.seeders: td:nth-child(5)
      seeders: { selector: ["td:nth-child(5)"], filters: [{ name: "parseNumber" }] },
      // Jackett fields.leechers: td:nth-child(6)
      leechers: { selector: ["td:nth-child(6)"], filters: [{ name: "parseNumber" }] },
      // Jackett fields.grabs: td:nth-child(7)
      completed: { selector: ["td:nth-child(7)"], filters: [{ name: "parseNumber" }] },
      // Jackett fields.date: td:nth-child(8) + filters timeago -> 对应本仓库 parseTTL
      time: { selector: ["td:nth-child(8)"], filters: [{ name: "parseTTL" }] },
      category: {
        selector: ["a[href^='torrents-search.php?cat=']"],
        attr: "href",
        filters: [{ name: "querystring", args: ["cat"] }, (query: string) => categoryMap[Number(query)] ?? query],
      },
      author: { selector: ["a[href*='account-details.php?id=']"] },
      // Jackett 的 downloadvolumefactor / uploadvolumefactor 以图片判定
      tags: [
        { name: "Free", selector: "img[src='images/free.png']", color: "blue" },
        { name: "2xUp", selector: "img[src='images/doubleupload.gif']", color: "green" },
      ],
      status: { text: ETorrentStatus.unknown },
    },
  },

  list: [
    {
      urlPattern: ["/(index.php|torrents-search.php)"],
    },
  ],

  detail: {
    urlPattern: ["/torrents-details\\.php\\?id=\\d+"],
    selectors: {
      title: { selector: ["title"], filters: [{ name: "split", args: ["Torrent Details: ", 1] }] },
      id: {
        selector: ["a[href^='download.php?id=']"],
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      link: { selector: ["a[href^='download.php?id=']"], attr: "href" },
    },
  },

  userInfo: {
    pickLast: ["id", "name"],
    process: [
      {
        requestConfig: { url: "/account-details.php" },
        selectors: {
          id: {
            selector: ["a[href*='account-details.php?id=']"],
            attr: "href",
            filters: [{ name: "querystring", args: ["id"] }],
          },
          name: { selector: ["div.np-info-row > span.k:contains('Username') + span.v"] },
          levelName: { selector: ["div.np-info-row > span.k:contains('Class') + span.v"] },
          joinTime: {
            selector: ["div.np-info-row > span.k:contains('Join Date') + span.v"],
            filters: [{ name: "parseTime", args: ["dd MMM yyyy, HH:mm"] }],
          },
          uploaded: {
            selector: ["div.np-info-row > span.k:contains('Uploaded') + span.v"],
            filters: [{ name: "parseSize" }],
          },
          downloaded: {
            selector: ["div.np-info-row > span.k:contains('Downloaded') + span.v"],
            filters: [{ name: "parseSize" }],
          },
          seeding: {
            selector: ["div.np-info-row > span.k:contains('Seeding') + span.v"],
            filters: [{ name: "parseNumber" }],
          },
          uploads: {
            selector: ["div.np-info-row > span.k:contains('Torrents posted') + span.v"],
            filters: [{ name: "parseNumber" }],
          },
        },
      },
      {
        requestConfig: { url: "/mybonus.php" },
        selectors: {
          bonus: {
            selector: ["span:contains('Your Points') ~ b"],
            filters: [{ name: "parseNumber" }],
          },
        },
      },
    ],
  },

  // 门槛取自 /faq.php「User Classes」各等级说明；同页汇总表的部分魔力值与之不一致
  levelRequirements: [
    { id: 1, name: "Flat Chested", privilege: "同时下载数 5" },
    {
      id: 2,
      name: "Modest Mounds",
      interval: "P30D",
      uploaded: "50GB",
      downloaded: "100GB",
      ratio: 1.0,
      bonus: 5000,
      privilege: "同时下载数 10",
    },
    {
      id: 3,
      name: "Well Endowed",
      interval: "P60D",
      uploaded: "100GB",
      downloaded: "200GB",
      ratio: 1.1,
      uploads: 10,
      bonus: 15000,
      privilege: "同时下载数 15；升级时获得 1 个邀请",
    },
    {
      id: 4,
      name: "Bombshell",
      interval: "P120D",
      uploaded: "2TB",
      downloaded: "500GB",
      ratio: 1.5,
      uploads: 50,
      bonus: 35000,
      privilege: "同时下载数 25",
    },
    {
      id: 5,
      name: "Top Heavy",
      interval: "P365D",
      uploaded: "4TB",
      downloaded: "800GB",
      ratio: 2.0,
      uploads: 100,
      bonus: 75000,
      privilege: "同时下载数 35",
    },
    {
      id: 6,
      name: "Titty Monster",
      interval: "P420D",
      uploaded: "8TB",
      downloaded: "1.2TB",
      ratio: 2.5,
      uploads: 200,
      bonus: 200000,
      privilege: "同时下载数 50；升级时获得 10 个邀请",
    },
    { id: 100, name: "VIP", groupType: "vip", privilege: "同时下载数不限；下载免费" },
    { id: 200, name: "Torrent Celery", groupType: "manager", privilege: "由管理组选出；同时下载数不限" },
    { id: 201, name: "Recruiter", groupType: "manager", privilege: "由管理组选出；同时下载数不限" },
    { id: 202, name: "Uploader", groupType: "manager", privilege: "每周至少发布 10 个种子；同时下载数不限" },
    { id: 203, name: "Editor", groupType: "manager", privilege: "可编辑站点内容；同时下载数不限" },
  ],
};

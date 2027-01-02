/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/btdirectory.yml
 *
 * BTdirectory（BT目录）—— 中文公开 DHT 爬虫索引站。
 *
 * 搜索：GET /en/search.html?name=<关键词>（无关键词：/en/hash-new.html 最新）。
 * 2026-12-16 实测：`/en/search.html?name=ubuntu` → 200（64KB，20 条）；结果行是
 * `article.item`（`<article class="item" data-key="<infohash>">`），内部结构：
 *   a[href^="/en/hash/"] > h4（<span class="label">类型</span>&nbsp;标题）
 *   p：Hot：937  Size：2.06 GB  Created：<time datetime="…Z">  File Count：14
 *   infohash 直接就在 href 的 `/en/hash/<hash>.html` 与 data-key 里。
 *
 * 2026-12-19 Jackett 换主域（https://github.com/Jackett/Jackett/commit/5afab83c0b65fbe22ad0c909d997c22e82dd6753 ）：
 * links 的 `btmulu.live` → `btmulu.net`（live 入 legacylinks）。实测 `https://btmulu.net/` 直连 200 / 56,943B，
 * `www.btmulu.cyou` 直连 200 / 57,792B；故 `btmulu.net` 提为首位，`btmulu.live` 移入 legacyUrls。
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "btdirectory",
  name: "BTdirectory",
  aka: ["BT目录", "btmulu"],
  description: "BTdirectory (BT目录) is a Public DHT Crawler",
  tags: ["综合"],

  type: "public",
  urls: [
    "https://btmulu.net/",
    "https://www.btmulu.cyou/",
    "https://www.btmulu.cfd/",
    "https://www.btmulu.help/",
    "https://www.btmulu.beauty/",
  ],
  legacyUrls: [
    "https://btmulu.live/",
    "https://www.btmulu.asia/",
    "https://www.btmulu.digital/",
    "https://www.btmulu.pw/",
    "https://www.btmulu.one/",
    "https://btmulu.work/",
    "https://www.btmulu.quest/",
    // 2027-01-02 实测 btmulu.cyou -> btmulu8.com；Jackett b5aa3d9c 列表的 btmulu.mom 暂不可达
    "https://www.btmulu8.com/",
  ],

  search: {
    keywordPath: "params.name",
    requestConfig: {
      url: "/en/search.html",
      responseType: "document",
    },
    requestConfigTransformer: ({ keywords, requestConfig }) => {
      if (!keywords) {
        requestConfig!.url = "/en/hash-new.html";
      }
      return requestConfig!;
    },
    advanceKeywordParams: { imdb: false },
    selectors: {
      rows: { selector: "article.item:has(a[href^='/en/hash/'])" },
      id: {
        selector: "a[href^='/en/hash/']",
        attr: "href",
        filters: [(q: string) => /([a-f0-9]{40})/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      infoHash: {
        selector: "a[href^='/en/hash/']",
        attr: "href",
        filters: [(q: string) => /([a-f0-9]{40})/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      title: {
        selector: "h4",
        elementProcess: (el: Element) => {
          const clone = el.cloneNode(true) as Element;
          clone.querySelectorAll("span.label").forEach((s) => s.remove());
          return (clone.textContent ?? "").trim();
        },
      },
      url: { selector: "a[href^='/en/hash/']", attr: "href" },
      time: { selector: "time", attr: "datetime", filters: [{ name: "parseTime" }] },
      size: {
        selector: "p",
        filters: [(q: string) => /Size[：:]\s*([\d.]+\s*[KMGT]?B)/i.exec(String(q))?.[1] ?? "", { name: "parseSize" }],
      },
      category: { text: "Other" },
    },
  },
};

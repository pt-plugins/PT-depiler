/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/52bt.yml
 *
 * 52BT —— 中文公开 BT 资源站（影视 / 音乐 / 书籍 / 软件等）。
 *
 * 站点搜索是**路径式**（关键词、分类、排序都拼在 URL path 里）：
 *   /search-<关键词|年份>-<catId>-<sort>-1.html?lang=en
 * 2026-12-16 实测：`search-ubuntu-0-2-1.html?lang=en` → 200（143KB，20 条结果），
 * 结果行是 `article.resource-card`；标题取 `a[href^="/hash/"]`（去掉分类 `span` 的【…】前缀）；
 * 时间/大小在 `div.meta span:nth-child(1|2)`。
 *
 * 分类（catId，来自 Jackett spec，站点设置）：0 全部 / 1 影视 / 2 音乐 / 3 图片 / 4 书籍 /
 * 5 压缩包 / 6 软件 / 7 其他；排序（sort）：2 创建时间（默认）/ 1 大小 / 0 相关度。
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "52bt",
  name: "52BT",
  description: "52BT is a Public tracker for MOVIES / TV / MUSIC / GENERAL",
  tags: ["综合"],

  type: "public",
  // 2027-01-02 按 Jackett 5d40d9a5 更新（两个新域实测 200）
  urls: ["https://n9fv9xl8.529075.xyz/", "https://2m80grq1.529076.xyz/"],

  // 上一轮 urls 与地址发布页；更早历史批次不保留
  legacyUrls: [
    "https://www.52btbt.icu/",
    "https://1czr17js.529075.xyz/",
    "https://5dnq5vkq.529076.xyz/",
    "https://ofp2vaxq.529075.xyz/",
    "https://f2cwrflq.529076.xyz/",
  ],

  category: [
    {
      name: "分类",
      key: "c",
      options: [
        { name: "全部", value: 0 },
        { name: "影视", value: 1 },
        { name: "音乐", value: 2 },
        { name: "图片", value: 3 },
        { name: "书籍", value: 4 },
        { name: "压缩包", value: 5 },
        { name: "软件", value: 6 },
        { name: "其他", value: 7 },
      ],
    },
    {
      name: "排序",
      key: "sort",
      options: [
        { name: "创建时间", value: 2 },
        { name: "大小", value: 1 },
        { name: "相关度", value: 0 },
      ],
    },
  ],

  search: {
    keywordPath: "params.__kw",
    requestConfig: {
      url: "/",
      responseType: "document",
      params: { __kw: "", c: 0, sort: 2 },
    },
    requestConfigTransformer: ({ keywords, requestConfig }) => {
      const params = requestConfig!.params as Record<string, any>;
      const cat = params.c ?? 0;
      const sort = params.sort ?? 2;
      delete params.__kw;
      delete params.c;
      delete params.sort;
      params.lang = "en";
      const kw = keywords ? encodeURIComponent(keywords) : String(new Date().getFullYear());
      requestConfig!.url = `/search-${kw}-${cat}-${sort}-1.html`;
      return requestConfig!;
    },
    advanceKeywordParams: { imdb: false },
    selectors: {
      rows: { selector: "article.resource-card" },
      id: {
        selector: "a[href^='/hash/']",
        attr: "href",
        filters: [(q: string) => /([a-f0-9]{40})/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      title: {
        selector: "a[href^='/hash/']",
        elementProcess: (el: Element) => {
          const clone = el.cloneNode(true) as Element;
          clone.querySelectorAll("span").forEach((s) => s.remove());
          return (clone.textContent ?? "").trim();
        },
      },
      url: { selector: "a[href^='/hash/']", attr: "href" },
      infoHash: {
        selector: "a[href^='/hash/']",
        attr: "href",
        filters: [(q: string) => /([a-f0-9]{40})/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      time: {
        selector: "div.meta span:nth-child(1)",
        filters: [
          (q: string) =>
            String(q)
              .replace(/^\s*Added[：:]\s*/i, "")
              .trim() + " +08:00",
          (q: string) => Date.parse(q) || 0,
        ],
      },
      size: {
        selector: "div.meta span:nth-child(2)",
        filters: [
          (q: string) =>
            String(q)
              .replace(/^\s*Size[：:]\s*/i, "")
              .trim(),
          { name: "parseSize" },
        ],
      },
      category: {
        selector: "a[href^='/hash/'] span",
        filters: [
          (q: string) =>
            String(q)
              .replace(/[【】]/g, "")
              .trim(),
        ],
      },
    },
  },
};

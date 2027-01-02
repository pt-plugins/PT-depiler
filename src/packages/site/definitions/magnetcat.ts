/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/magnetcat.yml
 *
 * 磁力猫（Magnet Cat）—— 中文公开磁力搜索站，与 52BT 同属一套模板（zsky 主题）。
 *
 * 搜索路径式：`/search-<关键词|年份>-<catId>-<sort>-1.html`（默认 cat 0 / sort 2）。
 * 2026-12-16 实测（经本地代理）：`search-ubuntu-0-2-1.html` → 200（161KB，20 条结果）。
 * 结果行：`article.zsky-result-row`；标题在 `a.zsky-result-name`（内部含分类 span，需去掉）；
 * 时间/大小在 `div.zsky-result-meta span:nth-child(1|2)`（添加时间：yyyy-MM-dd / 大小：2.7 GB）。
 * 注：本站在本机直连超时，只能走代理验证；定义本身不依赖代理。
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "magnetcat",
  name: "磁力猫",
  aka: ["Magnet Cat", "MagnetCat"],
  description: "Magnet Cat is a Public Tracker for MOVIES / TV / GENERAL",
  tags: ["综合"],

  type: "public",
  // 2027-01-02 按 Jackett ef9869ae 更新（四个新轮换域实测 200，ionwiegs 经代理）
  urls: [
    "https://magnetcatcat.com/",
    "https://clmclm.com/",
    "https://t6liyk03.8800591.xyz/",
    "https://xliqmqt0.8800592.xyz/",
    "https://4sgauvxm.8800593.xyz/",
    "https://ionwiegs.8800594.xyz/",
  ],

  // 上一轮 urls 中已不在当前 urls 的轮换域；更早历史批次不保留
  legacyUrls: [
    "https://u7ngg047.8800591.xyz/",
    "https://iwnczqz9.8800592.xyz/",
    "https://k1dmgrpo.8800593.xyz/",
    "https://i5s2o6zc.8800594.xyz/",
    "https://m4a7gbc5.8800591.xyz/",
    "https://lweacggi.8800592.xyz/",
    "https://c17ckwm5.8800593.xyz/",
    "https://4cgdqndp.8800594.xyz/",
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
        { name: "文档书籍", value: 4 },
        { name: "压缩文件", value: 5 },
        { name: "安装包", value: 6 },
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
      const kw = keywords ? encodeURIComponent(keywords) : String(new Date().getFullYear());
      requestConfig!.url = `/search-${kw}-${cat}-${sort}-1.html`;
      return requestConfig!;
    },
    advanceKeywordParams: { imdb: false },
    selectors: {
      rows: { selector: "article.zsky-result-row" },
      id: {
        selector: "a.zsky-result-name",
        attr: "href",
        filters: [(q: string) => /([a-f0-9]{40})/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      infoHash: {
        selector: "a.zsky-result-name",
        attr: "href",
        filters: [(q: string) => /([a-f0-9]{40})/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      title: {
        selector: "a.zsky-result-name",
        elementProcess: (el: Element) => {
          const clone = el.cloneNode(true) as Element;
          clone.querySelectorAll("span").forEach((s) => s.remove());
          return (clone.textContent ?? "").trim();
        },
      },
      url: { selector: "a.zsky-result-name", attr: "href" },
      time: {
        selector: "div.zsky-result-meta span:nth-child(1)",
        filters: [
          (q: string) =>
            String(q)
              .replace(/^\s*添加时间[：:]\s*/, "")
              .trim() + " +08:00",
          (q: string) => Date.parse(q) || 0,
        ],
      },
      size: {
        selector: "div.zsky-result-meta span:nth-child(2)",
        filters: [
          (q: string) =>
            String(q)
              .replace(/^\s*大小[：:]\s*/, "")
              .trim(),
          { name: "parseSize" },
        ],
      },
      category: { selector: "span.zsky-result-category" },
    },
  },
};

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/DivxTotal.cs
 *
 * DivxTotal —— 西班牙公开影视/剧集/软件站。
 *
 * 搜索：GET /page/<page>/?s=<关键词>（2026-12-16 实测 200，56KB）。
 * 结果表 `table.table`（class 无引号，Sizzle 可匹配）→ `tbody > tr`；
 * 每行 4 个 td：① `td:nth-child(1) a`（标题 + 详情链接，绝对 URL）② 类型（页面分类词，如 Accion）
 * ③ 日期 `dd-MM-yyyy` ④ 大小（可能为 `N/A`）。分类取其详情 URL 的**第一段路径**（peliculas /
 * peliculas-hd / series / programas / otros …），与 Jackett 的 `detailsStr.Split('/')[3]` 一致。
 * 搜索列表没有下载链接：详情页里的 `a[href*="download_tt.php"]` 才是种子链接（同 Jackett 的两步）。
 * 剧集（series）详情页有逐集的多条下载链接，本定义只取第一条（Jackett 会逐集展开成多条发布）。
 */
import { type ISiteMetadata } from "../types";

const divxCategoryMap: Record<string, string> = {
  peliculas: "Películas",
  "peliculas-hd": "Películas HD",
  "peliculas-3-d": "Películas 3D",
  "peliculas-dvdr": "Películas DVDR",
  "peliculas-4k": "Películas 4K",
  series: "Series",
  programas: "Programas",
  otros: "Otros",
};

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "es-ES",
  id: "divxtotal",
  name: "DivxTotal",
  description: "DivxTotal is a SPANISH public site for Movies, TV series and Software",
  tags: ["影视", "综合"],

  type: "public",
  urls: ["https://divxtotal.foo/"],
  legacyUrls: [
    "https://www.divxtotal.ms/",
    "https://www.divxtotal.fi/",
    "https://www.divxtotal.cat/",
    "https://www.divxtotal.pl/",
    "https://www.divxtotal.wf/",
    "https://www.divxtotal.win/",
    "https://www1.divxtotal.zip/",
    "https://www2.divxtotal.zip/",
    "https://www2.divxtotal.mov/",
    "https://divxtotal.io/",
  ],

  search: {
    keywordPath: "params.s",
    requestConfig: {
      url: "/page/1/",
      responseType: "document",
    },
    advanceKeywordParams: { imdb: false },
    selectors: {
      rows: { selector: "table.table tbody tr" },
      title: { selector: "td:nth-child(1) a", attr: "title" },
      url: { selector: "td:nth-child(1) a", attr: "href" },
      time: {
        selector: "td:nth-child(3)",
        filters: [
          (q: string) => {
            const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(q).trim());
            return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
          },
        ],
      },
      size: { selector: "td:nth-child(4)", filters: [{ name: "parseSize" }] },
      category: {
        selector: "td:nth-child(1) a",
        attr: "href",
        filters: [
          (q: string) => {
            try {
              const seg = new URL(String(q)).pathname.split("/").filter(Boolean)[0] ?? "";
              return divxCategoryMap[seg] ?? seg;
            } catch {
              return String(q);
            }
          },
        ],
      },
    },
  },

  detail: {
    urlPattern: ["^https://divxtotal\\.foo/(?!page/)"],
    selectors: {
      link: { selector: 'a[href*="download_tt.php"]', attr: "href" },
    },
  },
};

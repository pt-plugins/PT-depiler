/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/EpubLibre.cs
 *
 * EpubLibre —— 西语公有领域电子书站（«Más libros, Más libres»）。公开站，无登录。
 *
 * 站点搜索是 AJAX 接口（2026-12-16 实测）：
 *   GET /catalogo/index/{offset}/nuevo/todos/sin/todos/{query|--}/ajax
 *   → { contenido: "<html 片段>", autores, paginacion }
 * `contenido` 的 HTML 里，每本书是 `div.span2`（18 本/页）；真实字段：
 *   a[id=stk][href=/libro/detalle/<id>][data-content=...] → h2 作者 / h1 书名 / img[id=catalog] 封面
 *   data-content 内 `<div class="pull-right sprite idioma_N">` 给语言（1 español … 12 esperanto）。
 * 搜索结果本身没有下载链接：详情页 /libro/detalle/<id> 上的 `a#en_desc` 才是 magnet（Jackett 同此做法）。
 */
import { type ISiteMetadata } from "../types";

const languages: Array<[number, string]> = [
  [1, "español"],
  [2, "catalán"],
  [3, "euskera"],
  [4, "gallego"],
  [5, "inglés"],
  [6, "francés"],
  [7, "alemán"],
  [8, "sueco"],
  [9, "mandarín"],
  [10, "italiano"],
  [11, "portugués"],
  [12, "esperanto"],
];

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "es-ES",
  id: "epublibre",
  name: "EpubLibre",
  description: "EpubLibre is a Public site for Spanish-language ebooks (Más libros, Más libres)",
  tags: ["电子书"],

  type: "public",
  urls: ["https://www.epublibre.org/"],
  legacyUrls: ["https://epublibre.org/"],

  search: {
    // 关键词写进 URL path（不是 query 参数），故用 requestConfigTransformer 改写 url
    requestConfig: {
      url: "/catalogo/index/0/nuevo/todos/sin/todos/--/ajax",
      responseType: "json",
      headers: { "X-Requested-With": "XMLHttpRequest" },
    },
    requestConfigTransformer: ({ keywords, requestConfig }) => {
      if (keywords) {
        requestConfig!.url = `/catalogo/index/0/nuevo/todos/sin/todos/${encodeURIComponent(keywords)}/ajax`;
      }
      return requestConfig!;
    },
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      // contenido 是一段 HTML 字符串：用 DOMParser 解析后再按 div.span2 取行
      rows: {
        selector: "contenido",
        filter: (contenido: string | null) => {
          if (!contenido) return [];
          const doc = new DOMParser().parseFromString(String(contenido), "text/html");
          return Array.from(doc.querySelectorAll("div.span2"));
        },
      },
      id: {
        selector: "a[id=stk]",
        attr: "href",
        filters: [(q: string) => /\/detalle\/(\d+)/.exec(String(q))?.[1] ?? String(q)],
      },
      title: { selector: "h1" },
      author: { selector: "h2" },
      url: { selector: "a[id=stk]", attr: "href" },
      cover: { selector: "img[id=catalog]", attr: "src" },
      category: { text: "电子书" },
      tags: languages.map(([id, name]) => ({
        name,
        selector: `a[data-content*='idioma_${id}"']`,
        color: "blue-grey",
      })),
    },
  },

  // 搜索列表无下载链接：详情页上的 a#en_desc 是 magnet（与 Jackett 的 Download() 一致）
  detail: {
    urlPattern: ["/libro/detalle/\\d+"],
    selectors: {
      link: { selector: "a#en_desc", attr: "href" },
    },
  },
};

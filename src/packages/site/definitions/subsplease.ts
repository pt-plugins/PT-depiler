/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/SubsPlease.cs
 *
 * SubsPlease —— 公开的动画字幕组发布站（HorribleSubs / Erai 的替代）。
 *
 * 站点 JSON API（2026-12-16 实测）：
 *   GET /api/?tz=UTC&f=latest            无关键词 → 最新 20 条
 *   GET /api/?tz=UTC&f=search&s=<kw>      关键词搜索
 * 响应是以 "<show> - <episode>" 为 key 的**对象**（不是数组），值形如：
 *   { show, episode, release_date, page, image_url, downloads: [{ res, magnet }] }
 * 一条动画带多个分辨率（480 / 720 / 1080），每个下载分辨率各算一条种子（与 Jackett 一致）。
 * 站点没有大小字段：从 magnet 的 `&xl=` 参数取精确字节数（Jackett 同款做法）。
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "subsplease",
  name: "SubsPlease",
  description: "SubsPlease is a Public site for anime releases (HorribleSubs/Erai replacement)",
  tags: ["动漫"],

  type: "public",
  urls: ["https://subsplease.org/"],

  search: {
    keywordPath: "params.s",
    requestConfig: {
      url: "/api/",
      responseType: "json",
      params: { tz: "UTC", f: "latest" },
    },
    // 无关键词 → /api/?tz=UTC&f=latest；有关键词 → f=search&s=<kw>
    requestConfigTransformer: ({ keywords, requestConfig }) => {
      if (keywords) {
        requestConfig!.params.f = "search";
      } else {
        delete requestConfig!.params.s;
        requestConfig!.params.f = "latest";
      }
      return requestConfig!;
    },
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      // 响应是 { [key]: release } 的对象；把每个 release 的 downloads[] 摊平成「一个分辨率一行」
      rows: {
        selector: ":self",
        filter: (data: Record<string, any> | null) => {
          if (!data || typeof data !== "object") return [];
          return Object.values(data).flatMap((rel: any) =>
            Array.isArray(rel?.downloads)
              ? rel.downloads.map((d: any) => ({ ...rel, res: d?.res, magnet: d?.magnet }))
              : [],
          );
        },
      },
      id: {
        selector: "magnet",
        filters: [(q: string) => /urn:btih:([a-zA-Z0-9]+)/i.exec(String(q))?.[1]?.toLowerCase() ?? ""],
      },
      title: {
        selector: ":self",
        filters: [(row: any) => `[SubsPlease] ${row.show} - ${row.episode} (${row.res}p)`],
      },
      url: { selector: ":self", filters: [(row: any) => `/shows/${row.page}/`] },
      link: { selector: "magnet" },
      // "Wed, 16 Dec 2026 12:31:33 +0000" → 绝对时间戳
      time: {
        selector: "release_date",
        filters: [
          (q: string) => {
            const t = Date.parse(String(q));
            return Number.isNaN(t) ? 0 : t;
          },
        ],
      },
      size: {
        selector: "magnet",
        filters: [(q: string) => Number(/[?&]xl=(\d+)/.exec(String(q))?.[1] ?? 0)],
      },
      category: {
        selector: ":self",
        filters: [(row: any) => (String(row.episode ?? "").toLowerCase() === "movie" ? "Movie" : "Anime")],
      },
      cover: {
        selector: ":self",
        filters: [(row: any) => (row.image_url ? new URL(String(row.image_url), "https://subsplease.org/").href : "")],
      },
    },
  },
};

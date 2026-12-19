/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/Anilibria.cs
 *
 * AniLiberty（Anilibria）—— 俄语动漫在线/下载平台，公开站。
 *
 * 官方 JSON API（2026-12-16 实测，https://aniliberty.top/api/docs/v1）：
 *  - 最新：GET /api/v1/anime/torrents?limit=15            → { data: Torrent[], meta }
 *  - 搜索：GET /api/v1/app/search/releases?query=<kw>     → Release[]（只有 release 元数据）
 *    → 逐个 GET /api/v1/anime/torrents/release/<id>       → Torrent[]
 *  搜索是两步请求（Jackett 同样如此：先 search/releases 拿 id，再取每个 release 的 torrents），
 *  因此这里覆写 getSearchResult 自行组装 ITorrent[]。
 *
 * Torrent 字段：id / hash / size / label / magnet / seeders / leechers / completed_times /
 * created_at / updated_at / release{ type.value, year, name{main,english}, alias, poster.src }。
 */
import {
  EResultParseStatus,
  type ISearchEntryRequestConfig,
  type ISearchResult,
  type ISiteMetadata,
  type ITorrent,
} from "../types";
import BittorrentSite from "../schemas/AbstractBittorrentSite.ts";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "ru-RU",
  id: "anilibria",
  name: "Anilibria",
  aka: ["AniLiberty"],
  description: "Anilibria is a russian-language anime distribution platform (public)",
  tags: ["动漫"],

  type: "public",
  urls: ["https://aniliberty.top/"],
  legacyUrls: ["https://anilibria.tv/", "https://anilibria.top/"],
};

interface AnilibriaTorrent {
  id: number;
  hash: string;
  size: number;
  label: string;
  magnet?: string;
  seeders?: number;
  leechers?: number;
  completed_times?: number;
  created_at?: string;
  updated_at?: string;
  release?: {
    alias?: string;
    year?: number;
    name?: { main?: string; english?: string };
    type?: { value?: string };
    poster?: { src?: string };
  };
}

interface AnilibriaRelease {
  id?: number;
}

const SEARCH_LIMIT = 10; // 最多展开前 10 个 release 的 torrents，避免搜索时打太多请求

export default class Anilibria extends BittorrentSite {
  public override async getSearchResult(
    keywords?: string,
    _searchEntry: ISearchEntryRequestConfig = {},
  ): Promise<ISearchResult> {
    try {
      const torrents: AnilibriaTorrent[] = [];

      if (keywords) {
        const { data: releases } = await this.request<AnilibriaRelease[]>({
          url: "/api/v1/app/search/releases",
          params: { query: keywords },
          responseType: "json",
        });
        const ids = [
          ...new Set(
            (Array.isArray(releases) ? releases : [])
              .map((r) => r?.id)
              .filter((id): id is number => typeof id === "number"),
          ),
        ].slice(0, SEARCH_LIMIT);

        for (const id of ids) {
          try {
            const { data } = await this.request<AnilibriaTorrent[] | AnilibriaTorrent>({
              url: `/api/v1/anime/torrents/release/${id}`,
              responseType: "json",
            });
            if (Array.isArray(data)) torrents.push(...data);
            else if (data) torrents.push(data);
          } catch {
            // 某个 release 取不到不影响其它结果
          }
        }
      } else {
        const { data } = await this.request<{ data?: AnilibriaTorrent[] }>({
          url: "/api/v1/anime/torrents",
          params: { limit: 15 },
          responseType: "json",
        });
        torrents.push(...(data?.data ?? []));
      }

      const parsed = torrents.map((t) => this.torrentFromApi(t)).filter((t): t is ITorrent => Boolean(t));
      return {
        data: parsed,
        status: parsed.length ? EResultParseStatus.success : EResultParseStatus.noResults,
      };
    } catch (e) {
      return {
        data: [],
        status: EResultParseStatus.unknownError,
        statusMsg: e instanceof Error ? e.message : String(e),
      };
    }
  }

  private torrentFromApi(t: AnilibriaTorrent): ITorrent | null {
    if (!t || typeof t.id !== "number") return null;
    const rel = t.release;
    const mainName = rel?.name?.english ?? rel?.name?.main ?? "";
    const title = [mainName, t.label].filter(Boolean).join(" / ").trim();
    if (!title) return null;

    const time = t.created_at ? Date.parse(t.created_at) : NaN;
    const poster = rel?.poster?.src;
    const alias = rel?.alias ?? "";

    return {
      site: "anilibria",
      id: String(t.id),
      title,
      url: alias ? `/anime/releases/release/${alias}` : "/",
      link: t.magnet,
      infoHash: t.hash,
      size: t.size,
      time: Number.isNaN(time) ? undefined : time,
      seeders: t.seeders,
      leechers: t.leechers,
      completed: t.completed_times,
      category: rel?.type?.value ?? "Anime",
      cover: poster ? new URL(poster, "https://aniliberty.top/").href : undefined,
    };
  }
}

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/anthelion-api.yml
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/anthelion.me/config.json
 */
import Gazelle, { SchemaMetadata, commonPagesList, detailPageList } from "../schemas/Gazelle.ts";
import {
  ETorrentStatus,
  EResultParseStatus,
  type ISearchInput,
  type ISiteMetadata,
  type ITorrent,
  type IUserInfo,
  NoTorrentsError,
  NoUserInputError,
} from "../types.ts";
import { parseSizeString, parseTimeWithZone } from "../utils.ts";
import type { AxiosRequestConfig, AxiosResponse } from "axios";

interface IAnthelionApiResponse {
  status?: string;
  error?: string;
  response?: Record<string, unknown>;
}

const parseAnthelionApiNumber = (value: unknown): number | undefined => {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;

  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : undefined;
};

const parseAnthelionApiBytes = (value: unknown): number | undefined => {
  const numericValue = parseAnthelionApiNumber(value);
  if (typeof numericValue === "number") return numericValue;
  if (typeof value !== "string") return undefined;

  const parsed = parseSizeString(value.trim());
  return parsed > 0 || value.trim() === "0 B" ? parsed : undefined;
};

const parseAnthelionApiTime = (value: unknown): number | undefined => {
  if (typeof value !== "number" && typeof value !== "string") return undefined;

  const parsed = parseTimeWithZone(value, "+0000");
  return Number.isFinite(parsed) ? parsed : undefined;
};

const parseAnthelionApiBoolean = (value: unknown): boolean => {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value !== "" && value !== "0" && value.toLowerCase() !== "false";
  return false;
};

// Jackett anthelion-api.yml 的 caps.categorymappings
const apiCategoryNames: Record<string, string> = {
  "2000": "Movies",
  "2030": "Movies/SD",
  "2040": "Movies/HD",
  "2045": "Movies/UHD",
  "2050": "Movies/BluRay",
  "2080": "Movies/WEB-DL",
  "8000": "Other",
};

const formatApiCategory = (category: unknown): string => {
  const values = (Array.isArray(category) ? category : [category])
    .flatMap((value) => String(value ?? "").split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return values.map((value) => apiCategoryNames[value] ?? value).join(", ");
};

const apiHtmlEntities: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  "#39": "'",
  lt: "<",
  gt: ">",
};

const decodeApiEntities = (value: string): string =>
  value.replace(/&(amp|quot|apos|#0*39|lt|gt);/g, (entity, name: string) => {
    const key = name.startsWith("#") ? "#39" : name;
    return apiHtmlEntities[key] ?? entity;
  });

const getApiUrlParam = (value: string, ...keys: string[]): string | undefined => {
  try {
    const url = new URL(value);
    for (const key of keys) {
      const param = url.searchParams.get(key);
      if (param) return param;
    }
  } catch {
    // 非完整 URL 无法解析时交给后续 id 回退逻辑
  }
  return undefined;
};

const detailPageSelectors = {
  ...detailPageList.selectors,
  category: { text: "N/A" }, // 没有相关信息
  time: {
    ...detailPageList!.selectors!.time!,
    selector: ["+ tr span.time[title]", "+ tr span.time"],
    switchFilters: {
      "+ tr span.time": [
        (ts?: number) => {
          const offsetMinutes = new Date().getTimezoneOffset();
          const offsetMs = offsetMinutes * 60 * 1000;
          return (ts ?? 0) + offsetMs;
        },
      ],
    },
  },
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 5,
  lang: "en-US",
  id: "anthelion",
  name: "Anthelion",
  aka: ["ANT", "TehConnection"],
  description: "Anthelion (ANT) is a Private site for MOVIES",
  tags: ["电影"],
  timezoneOffset: "+0000",
  type: "private",
  schema: "Gazelle",
  urls: ["uggcf://naguryvba.zr/"],

  userInputSettingMeta: [
    {
      name: "apiKey",
      label: "API Key",
      hint: "必填；在 Anthelion Settings → API Keys 中生成，请勾选 User、Search 和 Download 权限。所有请求仅通过 API 发起，不再使用网页登录态。",
      required: true,
    },
    {
      name: "username",
      label: "用户名 / 用户 ID",
      hint: "必填；用于 API 的 getuserinfo 查询。成功刷新后会自动复用缓存，也可在此随时修改。",
      required: true,
    },
  ],

  category: [
    {
      name: "Category",
      key: "cat",
      options: Object.entries(apiCategoryNames).map(([value, name]) => ({ name, value })),
      cross: { mode: "comma" }, // Jackett: cat = join(Categories, ",")
    },
    {
      name: "Leech Status",
      key: "freetorrent",
      // API 的 freetorrent=0 表示“仅 Normal”，不是“全部”；默认不传该参数才返回全部促销状态。
      options: [
        { value: "0", name: "Normal" },
        { value: "1", name: "Free" },
        { value: "2", name: "Neutral" },
        { value: "3", name: "Either" },
      ],
    },
  ],

  search: {
    ...SchemaMetadata.search,
    keywordPath: "params.q",
    requestConfig: {
      url: "/api.php",
      responseType: "json",
      params: {
        t: "search",
        o: "json",
        limit: 100,
        offset: 0,
      },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ keywords, requestConfig }) => {
          requestConfig!.params ??= {};
          requestConfig!.params.t = "movie";
          requestConfig!.params.imdb = String(keywords ?? "").replace(/^tt/i, "");
          delete requestConfig!.params.q;
          return requestConfig!;
        },
      },
      tmdb: {
        requestConfigTransformer: ({ keywords, requestConfig }) => {
          requestConfig!.params ??= {};
          requestConfig!.params.t = "movie";
          requestConfig!.params.tmdb = keywords;
          delete requestConfig!.params.q;
          return requestConfig!;
        },
      },
    },
    selectors: { rows: { selector: "item" } },
  },

  list: [
    {
      ...commonPagesList,
      urlPattern: [...commonPagesList.urlPattern!, "/artist\\.php\\?tmdb=\\d+"],
      selectors: {
        time: {
          text: 0,
          selector: "span.time",
          filters: [
            { name: "parseTTL" },
            (ts: number) => {
              const offsetMinutes = new Date().getTimezoneOffset();
              const offsetMs = offsetMinutes * 60 * 1000;
              return ts + offsetMs;
            },
          ],
        },
      },
    },
    {
      ...detailPageList,
      selectors: detailPageSelectors,
    },
    // Top 10 不显示种子
  ],

  // Anthelion API：每个 API Key 每 10 秒最多 5 次请求；下载间隔 3 秒可避免批量推送触发 429。
  download: { interval: 3 },

  // 用户信息完全由下方的 API 请求获取；保留非空对象以让站点出现在「我的数据」中。
  userInfo: {
    pickLast: ["id", "name", "joinTime"],
  },

  levelRequirements: [
    {
      id: 1,
      name: "User",
      privilege: "Can download, upload, vote on requests, use advanced search, access top 10, and bookmark content.",
    },
    {
      id: 2,
      name: "Member",
      interval: "P2W",
      uploaded: "0.5TiB",
      ratio: 0.8,
      bonus: 5000,
      privilege: "Create & manage collections; Send invites",
    },
    {
      id: 3,
      name: "Power User",
      interval: "P1M",
      uploaded: "1TiB",
      ratio: 1,
      alternative: [{ uploads: 5 }, { adoptions: 10 }],
      bonus: 25000,
      privilege: "Upload images; Access Top 10; Purchase Invites; Invite forums",
    },
    {
      id: 4,
      name: "Fanatic",
      interval: "P3M",
      uploaded: "2TiB",
      ratio: 1.5,
      uploads: 5,
      alternative: [{ uploads: 25 }, { adoptions: 50 }],
      bonus: 100000,
      privilege: "Can have 1 personal collage; Receives periodic invites (max 1)",
    },
    {
      id: 5,
      name: "Elite",
      interval: "P6M",
      uploaded: "5TiB",
      ratio: 2.5,
      uploads: 10,
      alternative: [{ uploads: 100 }, { adoptions: 200 }],
      bonus: 250000,
      privilege:
        "Can have a up to 2 personal collages; Can foster additional torrents; Receives periodic invites (max 2)",
    },
    {
      id: 6,
      name: "Guru",
      interval: "P1Y",
      uploaded: "8TiB",
      ratio: 3,
      uploads: 25,
      alternative: [{ uploads: 250 }, { adoptions: 500 }],
      bonus: 500000,
      privilege:
        "Immune from being put on ratio watch; Can foster additional torrents; Receives periodic invites (max 4)",
    },
    {
      id: 7,
      name: "Torrent Master",
      interval: "P2Y",
      uploaded: "10TiB",
      ratio: 3.5,
      uploads: 50,
      alternative: [{ uploads: 500 }, { adoptions: 1000 }],
      bonus: 1000000,
      privilege:
        "Can have a up to 3 personal collages; Can edit any torrent; Can foster additional torrents; Inactivity immunity",
    },
  ],
};

export default class Anthelion extends Gazelle {
  private getAnthelionApiKey(): string {
    return String(this.userConfig.inputSetting?.apiKey ?? "").trim();
  }

  private getAnthelionApiIdentity(lastUserInfo: Partial<IUserInfo>): {
    type: "id" | "username";
    user: string;
  } {
    const configuredUser = String(this.userConfig.inputSetting?.username ?? "").trim();
    if (configuredUser) {
      return /^\d+$/.test(configuredUser)
        ? { type: "id", user: configuredUser }
        : { type: "username", user: configuredUser };
    }

    const cachedName = typeof lastUserInfo.name === "string" ? lastUserInfo.name.trim() : "";
    if (cachedName) return { type: "username", user: cachedName };

    const cachedId = String(lastUserInfo.id ?? "").trim();
    if (cachedId) return { type: "id", user: cachedId };

    throw new NoUserInputError("Anthelion 用户名 / 用户 ID");
  }

  private async getUserInfoFromAnthelionApi(lastUserInfo: Partial<IUserInfo>): Promise<IUserInfo> {
    const flushUserInfo = {
      id: lastUserInfo.id,
      name: lastUserInfo.name,
      joinTime: lastUserInfo.joinTime,
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
    } as IUserInfo;

    try {
      if (!this.getAnthelionApiKey()) {
        throw new NoUserInputError("API Key");
      }
      const identity = this.getAnthelionApiIdentity(lastUserInfo);
      // Anthelion's API selects the account by id or username; the API key is
      // attached as the X-API-KEY request header in request().
      const { data } = await this.request<IAnthelionApiResponse>({
        url: "/api.php",
        params: {
          action: "user",
          method: "getuserinfo",
          type: identity.type,
          user: identity.user,
        },
        responseType: "json",
      });

      if (data.status !== "success" || !data.response) {
        throw new Error(data.error || "Anthelion API returned an unsuccessful response");
      }

      const response = data.response;
      const apiUserInfo: Partial<IUserInfo> = {};
      const id = response.ID;
      const name = response.Username;
      const levelName = response.Class;
      if (typeof id === "number" || typeof id === "string") apiUserInfo.id = id;
      if (typeof name === "string") apiUserInfo.name = name;
      if (typeof levelName === "string") apiUserInfo.levelName = levelName;

      const joinTime = parseAnthelionApiTime(response.JoinDate);
      const lastAccessAt = parseAnthelionApiTime(response.LastAccess);
      if (typeof joinTime === "number") apiUserInfo.joinTime = joinTime;
      if (typeof lastAccessAt === "number") apiUserInfo.lastAccessAt = lastAccessAt;

      const uploaded = parseAnthelionApiBytes(response.Uploaded);
      const downloaded = parseAnthelionApiBytes(response.Downloaded);
      const seedingSize = parseAnthelionApiBytes(response.SeedSize);
      if (typeof uploaded === "number") apiUserInfo.uploaded = uploaded;
      if (typeof downloaded === "number") apiUserInfo.downloaded = downloaded;
      if (typeof seedingSize === "number") apiUserInfo.seedingSize = seedingSize;

      if (typeof uploaded === "number" && typeof downloaded === "number") {
        apiUserInfo.ratio = downloaded > 0 ? uploaded / downloaded : uploaded > 0 ? Number.POSITIVE_INFINITY : 0;
      }

      const seeding = parseAnthelionApiNumber(response.SeedCount);
      const bonus = parseAnthelionApiNumber(response.Orbs);
      const uploads = parseAnthelionApiNumber(response.Uploads);
      const adoptions = parseAnthelionApiNumber(response.Adoptions);
      const invites = parseAnthelionApiNumber(response.Invites);
      const grabbed = parseAnthelionApiNumber(response.Grabbed);
      const snatched = parseAnthelionApiNumber(response.Snatched);
      const forumPosts = parseAnthelionApiNumber(response.ForumPosts);
      const hitAndRuns = parseAnthelionApiNumber(response.HnR);
      if (typeof seeding === "number") apiUserInfo.seeding = seeding;
      if (typeof bonus === "number") apiUserInfo.bonus = bonus;
      if (typeof uploads === "number") apiUserInfo.uploads = uploads;
      if (typeof adoptions === "number") apiUserInfo.adoptions = adoptions;
      if (typeof invites === "number") apiUserInfo.invites = invites;
      if (typeof grabbed === "number") apiUserInfo.grabbed = grabbed;
      if (typeof snatched === "number") apiUserInfo.snatched = snatched;
      if (typeof forumPosts === "number") apiUserInfo.forumPosts = forumPosts;
      if (typeof hitAndRuns === "number") apiUserInfo.hitAndRuns = hitAndRuns;
      if (typeof response.UnreadMail !== "undefined") {
        apiUserInfo.messageCount = parseAnthelionApiBoolean(response.UnreadMail) ? 1 : 0;
      }

      Object.assign(flushUserInfo, apiUserInfo);
      if (this.metadata.levelRequirements && flushUserInfo.levelName) {
        flushUserInfo.levelId = this.guessUserLevelId(flushUserInfo);
      }
      flushUserInfo.status = EResultParseStatus.success;
    } catch (error) {
      if (import.meta.env.DEV) console.error(error);
      flushUserInfo.status = EResultParseStatus.parseError;

      if (error instanceof NoUserInputError) {
        flushUserInfo.status = EResultParseStatus.noUserInput;
      }
    }

    return flushUserInfo;
  }

  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    if (!this.allowQueryUserInfo) {
      return {
        site: this.metadata.id,
        status: EResultParseStatus.passParse,
        updateAt: +new Date(),
      } as IUserInfo;
    }

    return this.getUserInfoFromAnthelionApi(lastUserInfo);
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    const apiKey = this.getAnthelionApiKey();
    const requestUrl = new URL(`${axiosConfig.url ?? ""}`, this.url);
    if (apiKey && requestUrl.origin === new URL(this.url).origin && requestUrl.pathname === "/api.php") {
      axiosConfig.headers = {
        ...axiosConfig.headers,
        "X-API-KEY": apiKey,
      };
    }

    return super.request<T>(axiosConfig, checkLogin);
  }

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    if (!torrent.link) throw new Error("Anthelion: no download link");
    // A magnet or another site's link stays as it is and never gets our key
    if (new URL(torrent.link, this.url).host !== new URL(this.url).host) return torrent.link;

    // super makes a download link of one with torrentid=
    const { pathname, searchParams } = new URL(await super.getTorrentDownloadLink(torrent), this.url);
    const id = searchParams.get("id") ?? "";
    if (!/^\/(torrents|api)\.php$/.test(pathname) || searchParams.get("action") !== "download" || !/^\d+$/.test(id)) {
      throw new Error("Anthelion: not a torrent download link");
    }
    const apiKey = this.getAnthelionApiKey();
    if (!apiKey) throw new NoUserInputError("API Key");

    const link = new URL("/api.php", this.url);
    link.search = new URLSearchParams({ action: "download", id, api_key: apiKey }).toString();
    if (searchParams.get("usetoken") === "1") link.searchParams.set("usetoken", "1");
    return link.toString();
  }

  private transformAnthelionApiSearch(payload: any): ITorrent[] {
    const items = payload?.item ?? payload?.response?.item ?? payload?.response?.items;
    if (!Array.isArray(items) || items.length === 0) {
      throw new NoTorrentsError();
    }

    return items.map((item: Record<string, any>) => {
      const fixApiLink = (value: unknown) =>
        this.fixLink(decodeApiEntities(String(value ?? "")), { baseURL: this.url, url: "/api.php" });
      const link = fixApiLink(item.link);
      const guid = fixApiLink(item.guid);
      const id = String(
        item.torrentid ??
          item.torrentId ??
          item.torrent_id ??
          getApiUrlParam(link, "torrentid", "torrent_id", "id") ??
          getApiUrlParam(guid, "torrentid", "torrent_id", "id") ??
          item.id ??
          item.infohash ??
          guid ??
          link,
      );

      const downloadVolumeFactor = parseAnthelionApiNumber(item.downloadvolumefactor);
      const uploadVolumeFactor = parseAnthelionApiNumber(item.uploadvolumefactor);
      const tags: NonNullable<ITorrent["tags"]> = [];
      if (downloadVolumeFactor === 0) {
        tags.push({ name: "Free", color: "blue" });
      } else if (typeof downloadVolumeFactor === "number" && downloadVolumeFactor > 0 && downloadVolumeFactor < 1) {
        tags.push({ name: `${Math.round((1 - downloadVolumeFactor) * 100)}%`, color: "yellow" });
      }
      if (typeof uploadVolumeFactor === "number" && uploadVolumeFactor > 1) {
        tags.push({ name: `${uploadVolumeFactor}X`, color: "green" });
      }

      const subtitleParts = [
        item.year,
        item.resolution,
        item.media,
        item.container,
        item.codec,
        item.audioFormat,
        item.flags,
        item.tags,
      ].flatMap((value) => (Array.isArray(value) ? value : [value]));
      const subTitle = subtitleParts
        .map((value) => String(value ?? "").trim())
        .filter(Boolean)
        .join(" / ");

      const torrent = {
        site: this.metadata.id,
        id,
        title: decodeApiEntities(String(item.releaseName ?? item.title ?? id)),
        subTitle,
        url: guid || link,
        link,
        infoHash: item.infohash ? String(item.infohash) : undefined,
        time: parseAnthelionApiTime(item.pubDate) ?? 0,
        size: parseAnthelionApiBytes(item.size) ?? 0,
        seeders: parseAnthelionApiNumber(item.seeders) ?? 0,
        leechers: parseAnthelionApiNumber(item.leechers) ?? 0,
        completed: parseAnthelionApiNumber(item.grabs) ?? 0,
        category: formatApiCategory(item.category),
        tags,
        progress: 0,
        status: ETorrentStatus.unknown,
      } as ITorrent;
      if (typeof downloadVolumeFactor === "number") torrent.downloadVolumeFactor = downloadVolumeFactor;
      if (typeof uploadVolumeFactor === "number") torrent.uploadVolumeFactor = uploadVolumeFactor;
      if (item.imdb) torrent.ext_imdb = String(item.imdb).replace(/^tt/i, "");
      if (item.tmdb) torrent.ext_tmdb = String(item.tmdb);
      return torrent;
    });
  }

  /**
   * API 搜索返回 Torznab JSON；浏览页面时仍兼容 Gazelle 的详情页 HTML 解析。
   */
  public override transformSearchPage(doc: Document | object | any, searchConfig: ISearchInput): Promise<ITorrent[]> {
    if (!(doc instanceof Document)) {
      return Promise.resolve(this.transformAnthelionApiSearch(doc));
    }

    if (doc.querySelector("div#covers")) {
      searchConfig = {
        ...searchConfig,
        searchEntry: {
          ...searchConfig.searchEntry!,
          selectors: { ...searchConfig.searchEntry!.selectors!, ...detailPageSelectors },
        },
      };
    }

    return super.transformSearchPage(doc, searchConfig);
  }

  protected override getTorrentGroupInfo(group: HTMLTableRowElement, searchConfig: ISearchInput): Partial<ITorrent> {
    return this.getFieldsData(group, searchConfig.searchEntry!.selectors!, ["title", "category", "ext_imdb"]);
  }
}

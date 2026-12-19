/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/v3x.yml
 * @YataDefinitions https://github.com/Yata-Dash/Yata-Dash/blob/main/defs/trackers/v3x.json
 *
 * V3X —— 法国私有综合 PT 站（« Tracker BitTorrent privé »，站点文案 « Un index tenu par sa communauté »）。
 *
 * 站点是自研的 Next.js SPA（v3x.club）+ 独立 JSON API（api.v3x.club），不属于 NexusPHP / Unit3D /
 * Gazelle 等任何现有引擎，因此用 AbstractPrivateSite 模板 + 自定义请求与用户信息解析：
 *
 *  - 搜索：`GET https://api.v3x.club/indexer/search?apikey=<Key>&q=<kw>&cat=<ids>&limit=100`
 *      → `{ results: [...] }`（字段取自 Jackett v3x.yml：title / category / subcategory /
 *        details / download / infohash / tmdbid / pubdate / size / seeders / leechers / grabs /
 *        downloadvolumefactor / uploadvolumefactor）。
 *    Key 需带 **torznab** scope，只能放 query 的 `apikey`（Jackett 注释：不支持 `X-API-KEY` 头）。
 *    实测无效 Key：401 `{"error":"Invalid API Key or missing 'torznab' scope"}`。
 *
 *  - 用户信息：`GET https://api.v3x.club/api/me`，请求头 `Authorization: Bearer <Key>`
 *    （Yata-Dash 的 `api_key_header` 实现），Key 需带 **Profil (read)** scope。
 *    实测无 Key：401 `{"error":"invalid_key_or_scope"}`。
 *    `/api/me` 的字段映射取自 Yata-Dash v3x.json（该条目标注 TESTING：基于会员提供的响应样本，
 *    尚未在真实账户上验证）；其中 `downloadedReal` 落到 `trueDownloaded`。
 *
 * ⚠️ 目前没有真实 API Key，两个端点都只实测到 401 错误体；成功响应的结构依据 Jackett / Yata 的定义。
 *    站点等级阶梯（ranks）未知（Yata 说明 ranks 依赖 approved uploads，而 `/api/me` 不返回该项），
 *    所以不写 `levelRequirements`，`levelName` 直接取 `/api/me` 的 `level`。
 */
import type { AxiosError, AxiosRequestConfig, AxiosResponse } from "axios";
import {
  CFBlockedError,
  EResultParseStatus,
  NeedLoginError,
  NoUserInputError,
  type IElementQuery,
  type ISiteMetadata,
  type IUserInfo,
} from "../types";
import PrivateSite from "../schemas/AbstractPrivateSite.ts";

/** 分类 id 取自 Jackett v3x.yml 的 categorymappings（站点 API 的 category / subcategory 同值）。 */
const CATEGORY_MAP: Record<number, string> = {
  1000: "Jeux vidéo",
  2000: "Films",
  3000: "Audio",
  3010: "Musique MP3",
  3020: "Concerts & clips",
  3030: "Livres audio",
  3040: "Musique sans perte",
  3050: "Podcasts, karaoké, samples",
  4000: "Applications",
  4030: "Applications macOS",
  4050: "Jeux PC",
  4070: "Applications mobiles",
  5000: "Séries",
  5070: "Séries d'animation",
  5080: "Séries documentaires",
  7000: "Ebooks",
  7010: "Presse",
  7020: "Livres",
  7030: "BD, comics & mangas",
  7040: "Revues & manuels techniques",
  7050: "Partitions & JDR",
  8000: "Divers",
};

const parseTimeOrUndefined = (value: unknown): number | undefined => {
  if (typeof value === "number") {
    return value;
  }
  const text = String(value ?? "").trim();
  if (!text) {
    return undefined;
  }
  const time = Date.parse(text);
  return Number.isNaN(time) ? undefined : time;
};

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "fr-FR",
  id: "v3x",
  name: "V3X",
  description: "V3X is a FRENCH Private Torrent Tracker for MOVIES / TV / GENERAL",
  tags: ["综合", "影视"],

  type: "private",
  schema: "AbstractPrivateSite",

  timezoneOffset: "+0000",

  urls: ["https://v3x.club/"],
  // Jackett links 里的备用域，实测 302 回主域
  legacyUrls: ["https://v3x.tw/"],

  // Jackett v3x.yml：requestDelay: 2（秒）
  requestDelay: 2000,

  userInputSettingMeta: [
    {
      name: "apikey",
      label: "API Key",
      hint: "必填。在 V3X 的 Réglages → Intégrations 创建 API Key：搜索需要 torznab scope，用户信息需要 Profil (read) scope（建议同一把 Key 同时勾选两个 scope）",
      required: true,
    },
  ],

  category: [
    {
      name: "类别",
      key: "cat",
      options: Object.entries(CATEGORY_MAP).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "comma" }, // Jackett：cat = join(Categories, ",")
    },
  ],

  search: {
    keywordPath: "params.q",
    requestConfig: {
      url: "https://api.v3x.club/indexer/search",
      responseType: "json",
      params: {
        limit: 100,
        freeleech: 0,
      },
    },
    advanceKeywordParams: {
      // 框架没有 tmdb 高级检索参数；保持普通标题检索即可
      imdb: false,
    },
    selectors: {
      rows: { selector: "results" },
      id: { selector: ["id", "infohash"] },
      infoHash: { selector: "infohash" },
      title: { selector: "title" },
      url: { selector: "details" },
      link: { selector: "download" },
      time: { selector: "pubdate", filters: [{ name: "parseTime" }] },
      size: { selector: "size", filters: [{ name: "parseSize" }] },
      seeders: { selector: "seeders", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "leechers", filters: [{ name: "parseNumber" }] },
      completed: { selector: "grabs", filters: [{ name: "parseNumber" }] },
      category: {
        // Jackett：有 subcategory 时用 subcategory，否则用 category
        selector: ":self",
        filters: [
          (row: any): string => {
            const id = Number(row?.subcategory ?? row?.category);
            return CATEGORY_MAP[id] ?? String(row?.subcategory ?? row?.category ?? "Other");
          },
        ],
      },
      downloadVolumeFactor: {
        selector: "downloadvolumefactor",
        filters: [{ name: "parseNumber" }],
      },
      uploadVolumeFactor: {
        selector: "uploadvolumefactor",
        filters: [{ name: "parseNumber" }],
      },
      ext_tmdb: { selector: "tmdbid" },
    },
  },

  // 由下面的 getUserInfoResult 使用；selectors 的键即要取的用户信息字段
  userInfo: {
    selectors: {
      name: { selector: "username" },
      uploaded: { selector: "uploaded" },
      downloaded: { selector: "downloaded" },
      trueDownloaded: { selector: "downloadedReal" },
      ratio: { selector: "ratio" },
      bonus: { selector: "bonusPoints" },
      bonusPerHour: { selector: "pointsPerHour" },
      seeding: { selector: "seeding" },
      leeching: { selector: "leeching" },
      seedingTime: { selector: "seedTimeSeconds" },
      hnrUnsatisfied: { selector: "hitAndRun" },
      invites: { selector: "invitesLeft" },
      freeleechTokens: { selector: "freeleechTokens" },
      warnings: { selector: "warnings" },
      joinTime: { selector: "createdAt", filters: [parseTimeOrUndefined] },
      lastAccessAt: { selector: "lastLoginAt", filters: [parseTimeOrUndefined] },
      levelName: { selector: "level" },
    },
  },
};

export default class V3X extends PrivateSite {
  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    const url = `${axiosConfig.url ?? ""}`;
    const apikey = this.userConfig.inputSetting?.apikey?.trim();

    if (url.includes("/indexer/search")) {
      if (!apikey) {
        throw new NoUserInputError("API Key");
      }
      // Jackett 定义：索引搜索的 Key 走 query 参数 apikey（不支持 X-API-KEY 头）
      axiosConfig.params = { ...axiosConfig.params, apikey };
    } else if (url.includes("/api/me")) {
      if (!apikey) {
        throw new NoUserInputError("API Key");
      }
      // Yata-Dash：/api/me 用 Bearer 鉴权，Key 需带 Profil (read) scope
      axiosConfig.headers = { ...axiosConfig.headers, Authorization: `Bearer ${apikey}` };
    }

    try {
      return await super.request<T>(axiosConfig, checkLogin);
    } catch (error) {
      // 两个 API 在 Key 无效 / scope 不足时都返回 401（实测错误体见文件头）：
      // 对用户来说这是「API Key 没填对」，不是「Cookie 登录态掉了」
      if ((error as AxiosError)?.response?.status === 401) {
        throw new NoUserInputError("API Key");
      }
      throw error;
    }
  }

  /**
   * 用户信息取自 `GET https://api.v3x.club/api/me`（`Authorization: Bearer <Key>`），
   * 字段映射见上面的 `userInfo.selectors`。自行处理 401：Key 权限不足 / 失效 → noUserInput。
   */
  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    const flushUserInfo: IUserInfo = {
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
      id: lastUserInfo.id,
      name: lastUserInfo.name,
    };

    const apikey = this.userConfig.inputSetting?.apikey?.trim();
    if (!apikey) {
      flushUserInfo.status = EResultParseStatus.noUserInput;
      return flushUserInfo;
    }

    try {
      const { data } = await this.request<any>({ url: "https://api.v3x.club/api/me", responseType: "json" }, false);

      for (const [key, selector] of Object.entries(this.metadata.userInfo?.selectors ?? {})) {
        const value = this.getFieldData(data, selector as IElementQuery);
        if (value !== undefined && value !== null && value !== "") {
          flushUserInfo[key] = value;
        }
      }

      flushUserInfo.status = EResultParseStatus.success;
    } catch (error) {
      if (import.meta.env.DEV) console.error(error);

      flushUserInfo.status = EResultParseStatus.parseError;
      const status = (error as AxiosError)?.response?.status;
      if (error instanceof CFBlockedError) {
        flushUserInfo.status = EResultParseStatus.CFBlocked;
      } else if (error instanceof NeedLoginError) {
        flushUserInfo.status = EResultParseStatus.needLogin;
      } else if (error instanceof NoUserInputError || status === 401 || status === 403) {
        flushUserInfo.status = EResultParseStatus.noUserInput;
      }
    }

    return flushUserInfo;
  }
}

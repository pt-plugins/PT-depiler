/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/samaritano.yml
 *
 * Samaritano（SAM）—— 巴西私有综合站（葡语界面），**UNIT3D 9.2.0 (custom)**。
 *
 * 来源与证据：
 * - Jackett samaritano.yml 尾注 `# json UNIT3D 9.2.0 (custom)`；search 走 UNIT3D 官方
 *   `/api/torrents/filter`（`Authorization: Bearer <apikey>`，rows = `data[].attributes`），
 *   并给出 15 个 categorymappings 与促销字段（freeleech / featured / double_upload）。
 * - 2026-11-20 实测：`https://samaritano.cc/` → 302 `/login`，标题「Login - SAMARITANO」；
 *   `/api/user`、`/api/torrents`、`/api/torrents/filter` 未授权时均返回
 *   `401 {"message":"Unauthenticated."}` —— UNIT3D Bearer 鉴权 API 的标准响应。
 * - tracker-tracker registry（`platform: unit3d`，`last_updated` 2026-11-15）：等级阶梯来源。
 *
 * 无账号，HTML 列表页/详情页未实测，所以按 Jackett 已证实的部分覆写：
 * - 搜索走 `/api/torrents/filter`（需在站点 My Settings → API Key 取 apikey 填入）；
 * - 分类 id/名称取自 Jackett categorymappings（2026-10-06 最近更新）；
 * - 促销字段（freeleech 百分比、featured、double_upload、internal）在 parseTorrentRowForTags 里处理；
 * - 用户信息沿用 Unit3D 默认的登录态 HTML 解析（/api/user 虽存在，但没有账号实测其字段）。
 *
 * 等级阶梯取自 tracker-tracker registry 的 `userClasses[].requirements`（结构化字段），
 * 仅收录「有晋升要求」的用户组；Uploader / Editor / Trustee / Torrent Moderator / Modrador /
 * Administrator / Owner 等职务类或自由裁量组不收（与仓库既有约定一致）。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import Unit3D, {
  CategoryFree,
  freeleechFactorMap,
  type IUnit3DRawTorrent,
  pick,
  pickAttr,
  SchemaMetadata,
} from "../schemas/Unit3D.ts";
import type { ISearchInput, ISiteMetadata, ITorrent, ITorrentTag } from "../types";
import { buildCategoryOptionsFromDict } from "../utils.ts";

/** 分类 id → 名称，取自 Jackett samaritano.yml 的 categorymappings（15 项） */
const categoryMap: Record<number, string> = {
  1: "Filmes",
  2: "Séries",
  3: "Animes",
  4: "Cursos",
  5: "Games",
  6: "Livros",
  7: "HQs e Mangas",
  8: "AudioBooks",
  9: "Programas",
  10: "Materiais de Apoio",
  11: "Diversos",
  12: "Músicas",
  13: "Filmes - Qualidade Alternativa",
  14: "Séries - Qualidade Alternativa",
  15: "Animes - Qualidade Alternativa",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "pt-BR",

  id: "samaritano",
  name: "Samaritano",
  aka: ["SAM"],
  description: "Samaritano is a BRAZILIAN Private Torrent Tracker for MOVIES / TV / GENERAL (UNIT3D)",
  tags: ["综合"],

  type: "private",
  schema: "Unit3D",

  urls: ["https://samaritano.cc/"],

  userInputSettingMeta: [
    {
      name: "token",
      label: "API Key",
      hint: "在站点 个人设置（My Settings）→ API Key 页面获取 API Key 并填入此处",
      required: true,
    },
  ],

  category: [
    {
      name: "分类",
      key: "categories",
      options: buildCategoryOptionsFromDict(categoryMap),
      cross: { mode: "brackets" }, // 站点构造为 &categories[]=1&categories[]=2（对应 Jackett 的 categories[]）
    },
    CategoryFree,
  ],

  search: {
    ...SchemaMetadata.search,
    keywordPath: "params.name",
    requestConfig: {
      url: "/api/torrents/filter",
      responseType: "json",
      params: {
        perPage: 100,
      },
    },
    skipNonLatinCharacters: true,
    selectors: {
      rows: { selector: ["data.data", "data"] },
      id: { selector: ["id", "attributes.id"] },
      title: { selector: ["name", "attributes.name"] },
      url: {
        selector: ":self",
        filters: [(row: object) => `/torrents/${pickAttr(row, "id")}`],
      },
      link: { selector: ["download_link", "attributes.download_link"] },
      category: {
        selector: ":self",
        filters: [(row: object) => categoryMap[Number(pick(row, "category_id"))] ?? "Other"],
      },
      size: { selector: ["size", "attributes.size"] },
      time: {
        selector: ["created_at", "attributes.created_at"],
        // API 返回带 Z 的 ISO 8601 时间，先转绝对时间戳，避免 parseTimeWithZone 再套一次站点偏移
        filters: [(value: string | number) => (typeof value === "number" ? value : new Date(value).getTime())],
      },
      author: {
        selector: ["uploader.username", "uploader.name", "attributes.uploader.username", "attributes.uploader.name"],
      },
      seeders: { selector: ["seeders", "attributes.seeders"] },
      leechers: { selector: ["leechers", "attributes.leechers"] },
      completed: { selector: ["times_completed", "attributes.times_completed"] },
      comments: { text: 0 }, // 列表 API 不返回评论数
      ext_imdb: { selector: ["imdb_id", "attributes.imdb_id"], filters: [{ name: "extImdbId" }] },
      ext_tmdb: { selector: ["tmdb_id", "attributes.tmdb_id"] },
      ext_tvdb: { selector: ["tvdb_id", "attributes.tvdb_id"] },
      // tags 交由 parseTorrentRowForTags 处理
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Leech",
      privilege: "初始组；ratio 跌破 1.00 且 buffer 为负时会被降回该组",
    },
    {
      id: 2,
      name: "User",
      ratio: 0.4,
      privilege: "3 下载槽、可上传种子、可发邀请",
    },
    {
      id: 3,
      name: "Habitante",
      uploaded: "1TiB",
      ratio: 1.0,
      interval: "P1M",
      averageSeedingTime: "P7D",
      seedingSize: "1.5GiB",
      privilege: "15 下载槽",
    },
    {
      id: 4,
      name: "Benfeitor",
      uploaded: "5TiB",
      ratio: 1.0,
      interval: "P4M",
      averageSeedingTime: "P7D",
      seedingSize: "1.5GiB",
      privilege: "25 下载槽",
    },
    {
      id: 5,
      name: "Protetor",
      uploaded: "10TiB",
      ratio: 1.5,
      interval: "P5M",
      averageSeedingTime: "P1M",
      seedingSize: "1.5GiB",
      privilege: "25 下载槽",
    },
    {
      id: 6,
      name: "Sentinela",
      uploaded: "25TiB",
      ratio: 1.0,
      interval: "P6M",
      averageSeedingTime: "P1M",
      seedingSize: "1.5GiB",
      privilege: "30 下载槽",
    },
    {
      id: 7,
      name: "Bom-Samaritano",
      uploaded: "50TiB",
      ratio: 1.0,
      interval: "P1Y",
      averageSeedingTime: "P1M",
      seedingSize: "1.5GiB",
      privilege: "60 下载槽、Freeleech",
    },
    {
      id: 8,
      name: "Guardião",
      uploaded: "75TiB",
      ratio: 1.0,
      interval: "P12M",
      averageSeedingTime: "P1M2W1D",
      seedingSize: "1.5GiB",
      privilege: "80 下载槽、Freeleech、双倍上传、免 HnR 警告",
    },
    {
      id: 9,
      name: "Veterano",
      uploaded: "100TiB",
      ratio: 1.0,
      interval: "P1Y",
      averageSeedingTime: "P1M2W1D",
      privilege: "无限下载槽、Freeleech、双倍上传、免 HnR 警告、可绕过种子审核",
    },
    {
      id: 10,
      name: "Colaborador Junior",
      uploaded: "5TiB",
      ratio: 1.0,
      interval: "P1M",
      averageSeedingTime: "P7D",
      seedingSize: "1.5GiB",
      uploads: 50,
      privilege: "40 下载槽",
    },
    {
      id: 11,
      name: "Colaborador Pleno",
      uploaded: "10TiB",
      ratio: 1.0,
      interval: "P6M",
      averageSeedingTime: "P7D",
      seedingSize: "1.5GiB",
      uploads: 150,
      privilege: "50 下载槽、双倍上传",
    },
    {
      id: 12,
      name: "Colaborador Senior",
      uploaded: "25TiB",
      ratio: 1.0,
      interval: "P12M",
      averageSeedingTime: "P1M2W1D",
      seedingSize: "1.5GiB",
      uploads: 300,
      privilege: "60 下载槽、Freeleech、双倍上传",
    },
    {
      id: 13,
      name: "Cultivador",
      uploaded: "200TiB",
      ratio: 1.0,
      interval: "P1M",
      averageSeedingTime: "P1M",
      seedingSize: "5TiB",
      privilege: "无限下载槽、Freeleech、双倍上传、免 HnR 警告、可绕过种子审核",
    },
    {
      id: 14,
      name: "Arquivista",
      ratio: 1.0,
      interval: "P1M",
      averageSeedingTime: "P1M",
      seedingSize: "30TiB",
      privilege: "无限下载槽、Freeleech、双倍上传、免 HnR 警告、可绕过种子审核",
    },
  ],
};

export default class Samaritano extends Unit3D {
  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    // 仅给 API 请求附带 Bearer Token，避免影响用户信息等 HTML 页面的正常抓取
    if ((axiosConfig.url ?? "").includes("/api/")) {
      axiosConfig.headers = {
        ...axiosConfig.headers,
        Authorization: `Bearer ${this.userConfig.inputSetting?.token ?? ""}`,
        Accept: "application/json",
      };
    }

    return super.request<T>(axiosConfig, checkLogin);
  }

  /** API 的促销信息是结构化字段，Unit3D 默认的 DOM 选择器在 JSON 下取不到 */
  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: Element | Document | object,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    const raw = row as IUnit3DRawTorrent;
    const tags: ITorrentTag[] = [];

    const featured = pick(raw, "featured", false);
    const freeleech = String(pick(raw, "freeleech", ""));
    const doubleUpload = pick(raw, "double_upload", false);
    const internal = pick(raw, "internal", false);

    if (featured) {
      // featured（精选）在 Unit3D 中等价于 100% 免费 + 双倍上传
      torrent.downloadVolumeFactor = 0;
      torrent.uploadVolumeFactor = 2;
      tags.push({ name: "精选", color: "deep-purple" });
    } else {
      const downloadVolumeFactor = freeleechFactorMap[freeleech];
      if (downloadVolumeFactor !== undefined) {
        torrent.downloadVolumeFactor = downloadVolumeFactor;
      }

      // 与 Jackett 一致：double_upload 是布尔值，false 表示已知的「正常」（1），不是未知
      torrent.uploadVolumeFactor = doubleUpload ? 2 : 1;
    }

    if (internal) {
      tags.push({ name: "官方", color: "blue-darken-2" });
    }

    // 按 Jackett samaritano.yml 口径：minimumseedtime = 604800 秒（7 天）——
    // 「global MR is 0.4 but torrents must be seeded for 7 days regardless of ratio」
    // 即不分分享率，所有下载种子都需做种 7 天
    tags.push({ name: "H&R", color: "red" });

    torrent.tags = tags;
    return torrent;
  }
}

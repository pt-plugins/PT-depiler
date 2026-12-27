/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/stageabove-api.yml
 *
 * 站点于 2026-12 迁移为 StageAbove（戏台之上），由 NexusPHP 页面改为前后端分离的
 * Vue SPA + REST API（issue #1841）。旧定义 id 保持不变，旧域名移入 legacyUrls。
 *
 * 新站 API 约定（来自前端 bundle 与 issue #1841 中的响应样本）：
 *  - 站点设置中填写的个人 API Token 优先直连；未填写时由浏览器登录态 Cookie
 *    向 GET /session/token 换取临时 Token；
 *  - 业务 API 前缀为 /bff/web（issue #1894，旧 /api 前缀已 404），请求需带
 *    `Authorization: Bearer <token>`，响应为 `{ code, data, message }`；
 *  - 搜索 GET /bff/web/torrents（params: page/per_page/area/search/sort/order/promotion/category/tags）；
 *  - 用户信息 GET /bff/web/auth/me -> GET /bff/web/users/{id}。
 */
import { type AxiosRequestConfig, type AxiosResponse } from "axios";

import { type ISearchInput, type ISiteMetadata, type ITorrent, NeedLoginError } from "../types";
import { restoreSecureLink } from "../utils";
import PrivateSite, { SchemaMetadata } from "../schemas/AbstractPrivateSite.ts";

// tags 含成人标记，站点地址必须 rot13 保存；需要明文 origin 时从同一份 rot13 字面量派生。
const SITE_ORIGIN = restoreSecureLink("uggcf://jjj.fgntrnobir.gbc/").replace(/\/+$/, "");

const API_BASE = "/bff/web";
const API_PREFIX = `${API_BASE}/`;

interface IStageAboveResponse<T> {
  code: number;
  data: T;
  message?: string;
}

interface IStageAboveUser {
  id: number;
  username: string;
  added?: string;
  uploaded?: number;
  downloaded?: number;
  ratio?: number;
  seedbonus?: number;
  seed_points?: number;
  seeding_count?: number;
  leeching_count?: number;
  seedtime?: number;
  leechtime?: number;
  snatches?: number;
  uploads?: number;
  invites?: number;
  class?: number;
  class_name?: string;
}

interface IStageAboveTorrent {
  id: number;
  name: string;
  small_descr?: string;
  category_name?: string;
  download_url?: string;
  added?: string;
  size?: number;
  seeders?: number;
  leechers?: number;
  times_completed?: number;
  comments?: number;
  owner_name?: string;
  tag_names?: string[];
  tags?: string;
  promotion_active?: boolean;
  promotion?: {
    text?: string;
    up_multiplier?: number;
    down_multiplier?: number;
  };
  area?: string;
  hr?: number;
  seedbox?: boolean;
}

/**
 * `data.class` 沿用 NexusPHP 的原始 class 常量：
 *   0 Peasant / 1 User / 2 Power User / 3 Elite User / 4 Crazy User / 5 Insane User /
 *   6 Veteran User / 7 Extreme User / 8 Ultimate User / 9 Stage Master /
 *   10 VIP / 11 Retiree / 12 Uploader / 13 Team Leader / 14 Moderator /
 *   15 Administrator / 16 Sysop / 17 Staff Lead
 *
 * VIP/管理组按 types/userinfo.ts 的组别约定（user 0-99、vip 100-199、manager 200-299）重新编号。
 */
const levelIdFromClass: Record<number, number> = {
  10: 100, // VIP
  11: 200, // Retiree
  12: 201, // Uploader
  13: 202, // Team Leader
  14: 203, // Moderator
  15: 204, // Administrator
  16: 205, // Sysop
  17: 206, // Staff Lead
};

const getLevelIdFromClass = (userClass: number): number => levelIdFromClass[userClass] ?? userClass;

const levelNameFromClass: Record<number, string> = {
  0: "布衣",
  1: "看客",
  2: "熟客",
  3: "雅士",
  4: "戏痴",
  5: "戏狂",
  6: "老票友",
  7: "名票",
  8: "名角",
  9: "台柱",
  10: "贵宾",
  11: "养老族",
  12: "发布员",
  13: "组长",
  14: "总版主",
  15: "管理员",
  16: "系统管理员",
  17: "站长",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "zh-CN",

  id: "ptskit",
  name: "StageAbove",
  aka: ["戏台之上", "PTSkit", "拾刻"],
  description: "戏台之上",
  tags: ["短剧", "成人"],
  timezoneOffset: "+0800",

  collaborator: ["zhuweitung"],

  type: "private",
  schema: "AbstractPrivateSite",

  // 成人站，全部写 rot13；旧 PTSkit 域名保留在 legacyUrls。
  urls: ["uggcf://jjj.fgntrnobir.gbc/"],
  legacyUrls: ["uggcf://jjj.cgfxvg.pbz/", "uggcf://jjj.cgfxvg.bet/", "uggcf://jjj.cgfxvg.arg/"],

  userInputSettingMeta: [
    {
      name: "apiToken",
      label: "API Token",
      hint: "可选；在站点「安全设定 → API Token」中生成并填入（Token 只在创建时显示一次）。填写后优先使用该 Token 调用 API，留空则继续使用浏览器登录态。",
      required: false,
    },
  ],

  category: [
    {
      name: "分类",
      key: "category",
      options: [
        { name: "短剧", value: 1 },
        { name: "有声书", value: 2 },
        { name: "电影", value: 3 },
        { name: "剧集", value: 4 },
        { name: "动漫", value: 5 },
        { name: "漫画", value: 6 },
        { name: "游戏", value: 7 },
        { name: "音乐", value: 8 },
        { name: "体育", value: 9 },
        { name: "纪录片", value: 10 },
        { name: "MV", value: 11 },
        { name: "其他", value: 12 },
      ],
    },
    {
      name: "区域",
      key: "area",
      options: [
        { name: "官方种子", value: "official" },
        { name: "转载种子", value: "reprint" },
        { name: "成人种子", value: "adult" },
      ],
    },
    {
      name: "优惠",
      key: "promotion",
      options: [
        { name: "Free", value: 2 },
        { name: "2X", value: 3 },
        { name: "2X Free", value: 4 },
        { name: "50%", value: 5 },
        { name: "30%", value: 7 },
      ],
    },
  ],

  search: {
    keywordPath: "params.search",
    requestConfig: {
      method: "GET",
      url: `${API_BASE}/torrents`,
      responseType: "json",
      withCredentials: true,
      params: {
        page: 1,
        per_page: 100,
        sort: "id",
        order: "desc",
      },
    },
    selectors: {
      rows: { selector: "data.items" },
      id: { selector: "id" },
      title: { selector: "name" },
      subTitle: { selector: "small_descr" },
      category: { selector: "category_name" },
      url: {
        selector: ":self",
        filters: [(row: IStageAboveTorrent) => `${SITE_ORIGIN}/torrents/${row.id}`],
      },
      link: {
        selector: ":self",
        filters: [
          (row: IStageAboveTorrent) => {
            // 旧接口样本中的 download_url 仍可能是 /api/ 前缀，统一改写到当前 API 前缀。
            const downloadUrl = row.download_url?.replace(/^\/api\//, API_PREFIX);
            return downloadUrl
              ? new URL(downloadUrl, `${SITE_ORIGIN}/`).toString()
              : `${SITE_ORIGIN}${API_PREFIX}torrents/${row.id}/download`;
          },
        ],
      },
      time: { selector: "added", filters: [{ name: "parseTime" }] },
      size: { selector: "size" },
      seeders: { selector: "seeders" },
      leechers: { selector: "leechers" },
      completed: { selector: "times_completed" },
      comments: { selector: "comments" },
      author: { selector: "owner_name" },
      downloadVolumeFactor: {
        selector: ":self",
        filters: [
          (row: IStageAboveTorrent) =>
            row.promotion_active && typeof row.promotion?.down_multiplier === "number"
              ? row.promotion.down_multiplier
              : 1,
        ],
      },
      uploadVolumeFactor: {
        selector: ":self",
        filters: [
          (row: IStageAboveTorrent) =>
            row.promotion_active && typeof row.promotion?.up_multiplier === "number" ? row.promotion.up_multiplier : 1,
        ],
      },
    },
  },

  searchEntry: {
    global: {
      name: "全站搜索",
      enabled: true,
    },
    official: {
      name: "官方种子",
      enabled: false,
      requestConfig: { params: { area: "official" } },
    },
    reprint: {
      name: "转载种子",
      enabled: false,
      requestConfig: { params: { area: "reprint" } },
    },
    adult: {
      name: "成人种子",
      enabled: false,
      requestConfig: { params: { area: "adult" } },
    },
  },

  userInfo: {
    pickLast: ["id", "name", "joinTime"],
    process: [
      {
        requestConfig: { method: "GET", url: `${API_BASE}/auth/me`, responseType: "json" },
        selectors: {
          id: { selector: "data.user.id" },
          name: { selector: "data.user.username" },
        },
      },
      {
        requestConfig: { method: "GET", url: `${API_BASE}/users/$id$`, responseType: "json" },
        assertion: { id: "url" },
        selectors: {
          id: { selector: "data.id" },
          name: { selector: "data.username" },
          joinTime: { selector: "data.added", filters: [{ name: "parseTime" }] },
          uploaded: { selector: "data.uploaded" },
          downloaded: { selector: "data.downloaded" },
          ratio: { selector: "data.ratio" },
          bonus: { selector: "data.seedbonus" },
          seedingBonus: { selector: "data.seed_points" },
          // 顶层 seeding_count / leeching_count 可能滞后，优先取实时聚合 stats.* 并回落顶层字段。
          seeding: { selector: ["data.stats.seeding", "data.seeding_count"] },
          leeching: { selector: ["data.stats.leeching", "data.leeching_count"] },
          seedingTime: { selector: "data.seedtime" },
          leechingTime: { selector: "data.leechtime" },
          snatches: { selector: ["data.stats.snatches", "data.snatches"] },
          uploads: { selector: ["data.stats.uploads", "data.uploads"] },
          invites: { selector: "data.invites" },
          levelName: {
            selector: ":self",
            filters: [
              (payload: IStageAboveResponse<IStageAboveUser>) => {
                const user = payload?.data;
                return (user?.class != null ? levelNameFromClass[user.class] : undefined) ?? user?.class_name ?? "";
              },
            ],
          },
          levelId: { selector: "data.class", filters: [getLevelIdFromClass] },
        },
      },
      {
        requestConfig: { method: "GET", url: `${API_BASE}/messages/unread`, responseType: "json" },
        selectors: {
          messageCount: { selector: "data.unread" },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 0,
      name: "布衣",
      nameAka: ["Peasant"],
      privilege: "初始等级",
    },
    {
      id: 1,
      name: "看客",
      nameAka: ["User"],
      privilege: "注册即获得；可求种、候选、评论、使用集市。",
    },
    {
      id: 2,
      name: "熟客",
      nameAka: ["Power User"],
      interval: "P4W",
      downloaded: "50GB",
      ratio: 1.05,
      seedingBonus: 40000,
      privilege: "可发布种子；首次升级奖励：永久邀请 × 1。",
    },
    {
      id: 3,
      name: "雅士",
      nameAka: ["Elite User"],
      interval: "P8W",
      downloaded: "120GB",
      seedingBonus: 80000,
      ratio: 1.55,
    },
    {
      id: 4,
      name: "戏痴",
      nameAka: ["Crazy User"],
      interval: "P15W",
      downloaded: "300GB",
      seedingBonus: 150000,
      ratio: 2.05,
      privilege: "首次升级奖励：永久邀请 × 2。",
    },
    {
      id: 5,
      name: "戏狂",
      nameAka: ["Insane User"],
      interval: "P25W",
      downloaded: "500GB",
      seedingBonus: 250000,
      ratio: 2.55,
    },
    {
      id: 6,
      name: "老票友",
      nameAka: ["Veteran User"],
      interval: "P40W",
      downloaded: "750GB",
      seedingBonus: 400000,
      ratio: 3.05,
      privilege: "首次升级奖励：永久邀请 × 3。",
    },
    {
      id: 7,
      name: "名票",
      nameAka: ["Extreme User"],
      interval: "P60W",
      downloaded: "1024GB",
      seedingBonus: 600000,
      ratio: 3.55,
    },
    {
      id: 8,
      name: "名角",
      nameAka: ["Ultimate User"],
      interval: "P80W",
      downloaded: "1536GB",
      seedingBonus: 800000,
      ratio: 4.05,
      privilege: "首次升级奖励：永久邀请 × 5。",
    },
    {
      id: 9,
      name: "台柱",
      nameAka: ["Stage Master", "Nexus Master"],
      interval: "P100W",
      downloaded: "3072GB",
      seedingBonus: 1000000,
      ratio: 4.55,
      privilege: "首次升级奖励：永久邀请 × 10。",
    },
    {
      id: 100,
      groupType: "vip",
      name: "贵宾",
      nameAka: ["VIP"],
      privilege: "特殊等级，不参与自动升级；可使用资源界面、发送邀请。",
    },
    {
      id: 200,
      groupType: "manager",
      name: "养老族",
      nameAka: ["Retiree"],
      privilege: "特殊等级，不参与自动升级。",
    },
    {
      id: 201,
      groupType: "manager",
      name: "发布员",
      nameAka: ["Uploader"],
      privilege: "特殊等级，不参与自动升级；可发布官方区域。",
    },
    {
      id: 202,
      groupType: "manager",
      name: "组长",
      nameAka: ["Team Leader"],
      privilege: "特殊等级，不参与自动升级。",
    },
    {
      id: 203,
      groupType: "manager",
      name: "总版主",
      nameAka: ["Moderator"],
      privilege: "特殊等级，不参与自动升级。",
    },
    {
      id: 204,
      groupType: "manager",
      name: "管理员",
      nameAka: ["Administrator"],
      privilege: "特殊等级，不参与自动升级。",
    },
    {
      id: 205,
      groupType: "manager",
      name: "系统管理员",
      nameAka: ["Sysop"],
      privilege: "特殊等级，不参与自动升级。",
    },
    {
      id: 206,
      groupType: "manager",
      name: "站长",
      nameAka: ["Staff Lead"],
      privilege: "特殊等级，不参与自动升级。",
    },
  ],
};

export default class StageAbove extends PrivateSite {
  private apiToken?: string;

  /**
   * 优先使用站点设置中的个人 API Token；未填写时再由浏览器登录态 Cookie
   * 通过 GET /session/token 换取临时 API Bearer Token。
   * 调用 super.request 以避免再次进入本类对业务 API 的分支。
   */
  private async getApiToken(force: boolean = false): Promise<string> {
    const configuredToken = String(this.userConfig.inputSetting?.apiToken ?? "").trim();
    if (configuredToken) {
      return configuredToken;
    }

    if (!force && this.apiToken) {
      return this.apiToken;
    }

    const { data } = await super.request<IStageAboveResponse<{ token?: string }>>({
      method: "GET",
      url: "/session/token",
      responseType: "json",
      withCredentials: true,
    });
    const token = data?.data?.token?.trim();
    if (!token) {
      throw new NeedLoginError("StageAbove 登录令牌获取失败");
    }
    this.apiToken = token;
    return token;
  }

  private async requestApi<T>(axiosConfig: AxiosRequestConfig, checkLogin: boolean = true): Promise<AxiosResponse<T>> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        this.apiToken = undefined;
      }
      const token = await this.getApiToken();

      const config: AxiosRequestConfig = {
        ...axiosConfig,
        baseURL: axiosConfig.baseURL ?? this.url,
        withCredentials: true,
        headers: {
          ...axiosConfig.headers,
          Authorization: `Bearer ${token}`,
        },
      };

      try {
        const response = await super.request<T>(config, checkLogin);
        const payload = response.data as IStageAboveResponse<unknown> | undefined;
        if (payload && typeof payload === "object" && "code" in payload) {
          if (payload.code === 0) {
            return response;
          }
          if (payload.code === 401) {
            throw new NeedLoginError(payload.message || "未登录");
          }
          throw new Error(payload.message || `StageAbove API 错误：${payload.code}`);
        }
        return response;
      } catch (e) {
        // API Token 过期时换一枚 Token 重试一次；Cookie 会话失效则由 getApiToken 抛 NeedLoginError。
        if (checkLogin && attempt === 0 && e instanceof NeedLoginError) {
          this.apiToken = undefined;
          continue;
        }
        throw e;
      }
    }

    throw new NeedLoginError();
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    let url = `${axiosConfig.url ?? ""}`;
    if (url.startsWith("/api/")) {
      url = `${API_BASE}/${url.slice(5)}`;
      axiosConfig.url = url;
    }
    if (url.startsWith(API_PREFIX)) {
      return this.requestApi<T>(axiosConfig, checkLogin);
    }

    axiosConfig.withCredentials ??= true;
    return super.request<T>(axiosConfig, checkLogin);
  }

  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: IStageAboveTorrent,
    _searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    const tags = torrent.tags ?? [];

    if (row.area === "official") {
      tags.push({ name: "官方" });
    }
    if (row.hr === 1) {
      tags.push({ name: "H&R" });
    }
    if (row.seedbox) {
      tags.push({ name: "SeedBox" });
    }

    if (Array.isArray(row.tag_names) && row.tag_names.length > 0) {
      tags.push(...row.tag_names.map((name) => ({ name })));
    } else if (typeof row.tags === "string" && row.tags.trim()) {
      tags.push(
        ...row.tags
          .split(/[,，]/)
          .map((name) => name.trim())
          .filter(Boolean)
          .map((name) => ({ name })),
      );
    }

    torrent.tags = tags;
    return torrent;
  }

  public override async getTorrentDownloadRequestConfig(torrent: ITorrent): Promise<AxiosRequestConfig> {
    const config = await super.getTorrentDownloadRequestConfig(torrent);
    const token = await this.getApiToken();
    return {
      ...config,
      withCredentials: true,
      headers: {
        ...config.headers,
        Authorization: `Bearer ${token}`,
      },
    };
  }
}

/**
 * 站点于 2026-12 迁移为 StageAbove（戏台之上），由 NexusPHP 页面改为前后端分离的
 * Vue SPA + REST API（issue #1841）。旧定义 id 保持不变，旧域名移入 legacyUrls。
 *
 * 新站 API 约定（来自前端 bundle 与 issue #1841 中的响应样本）：
 *  - 浏览器登录态 Cookie 先换取 GET /session/token 返回的 API Token；
 *  - 所有 /api/* 请求需带 `Authorization: Bearer <token>`，响应为 `{ code, data, message }`；
 *  - 搜索 GET /api/torrents（params: page/per_page/area/search/sort/order/promotion/category/tags）；
 *  - 用户信息 GET /api/auth/me -> GET /api/users/{id}。
 */
import { type AxiosRequestConfig, type AxiosResponse } from "axios";

import { type ISearchInput, type ISiteMetadata, type ITorrent, NeedLoginError } from "../types";
import { restoreSecureLink } from "../utils";
import PrivateSite, { SchemaMetadata } from "../schemas/AbstractPrivateSite.ts";

// tags 含成人标记，站点地址必须 rot13 保存；需要明文 origin 时从同一份 rot13 字面量派生。
const SITE_ORIGIN = restoreSecureLink("uggcf://jjj.fgntrnobir.gbc/").replace(/\/+$/, "");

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

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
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

  category: [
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
      url: "/api/torrents",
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
          (row: IStageAboveTorrent) =>
            row.download_url
              ? new URL(row.download_url, `${SITE_ORIGIN}/`).toString()
              : `${SITE_ORIGIN}/api/torrents/${row.id}/download`,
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
        requestConfig: { method: "GET", url: "/api/auth/me", responseType: "json" },
        selectors: {
          id: { selector: "data.user.id" },
          name: { selector: "data.user.username" },
        },
      },
      {
        requestConfig: { method: "GET", url: "/api/users/$id$", responseType: "json" },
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
          seeding: { selector: "data.seeding_count" },
          leeching: { selector: "data.leeching_count" },
          seedingTime: { selector: "data.seedtime" },
          leechingTime: { selector: "data.leechtime" },
          snatches: { selector: "data.snatches" },
          uploads: { selector: "data.uploads" },
          invites: { selector: "data.invites" },
          levelName: { selector: "data.class_name" },
          levelId: { selector: "data.class", filters: [getLevelIdFromClass] },
        },
      },
      {
        requestConfig: { method: "GET", url: "/api/messages/unread", responseType: "json" },
        selectors: {
          messageCount: { selector: "data.unread" },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 0,
      name: "Peasant",
    },
    {
      id: 1,
      name: "User",
      privilege: "新用户的默认级别。只能在每周六中午12点至每周日晚上11点59分发布种子。",
    },
    {
      id: 2,
      name: "Power User",
      interval: "P4W",
      downloaded: "50GB",
      ratio: 1.05,
      seedingBonus: 40000,
      privilege:
        '得到一个邀请名额；可以直接发布种子；可以查看NFO文档；可以查看用户列表；可以请求续种； 可以发送邀请； 可以查看排行榜；可以查看其它用户的种子历史(如果用户隐私等级未设置为"强")； 可以删除自己上传的字幕。',
    },
    {
      id: 3,
      name: "Elite User",
      interval: "P8W",
      downloaded: "120GB",
      seedingBonus: 80000,
      ratio: 1.55,
      privilege: "Elite User及以上用户封存账号后不会被删除。",
    },
    {
      id: 4,
      name: "Crazy User",
      interval: "P15W",
      downloaded: "300GB",
      seedingBonus: 150000,
      ratio: 2.05,
      privilege: "得到两个邀请名额；可以在做种/下载/发布的时候选择匿名模式。",
    },
    {
      id: 5,
      name: "Insane User",
      interval: "P25W",
      downloaded: "500GB",
      seedingBonus: 250000,
      ratio: 2.55,
      privilege: "可以查看普通日志。",
    },
    {
      id: 6,
      name: "Veteran User",
      interval: "P40W",
      downloaded: "750GB",
      seedingBonus: 400000,
      ratio: 3.05,
      isKept: true,
      privilege: "得到三个邀请名额；可以查看其它用户的评论、帖子历史。Veteran User及以上用户会永远保留账号。",
    },
    {
      id: 7,
      name: "Extreme User",
      interval: "P60W",
      downloaded: "1TB",
      seedingBonus: 600000,
      ratio: 3.55,
      isKept: true,
      privilege: "可以更新过期的外部信息；可以查看Extreme User论坛。",
    },
    {
      id: 8,
      name: "Ultimate User",
      interval: "P80W",
      downloaded: "1.5TB",
      seedingBonus: 800000,
      ratio: 4.05,
      isKept: true,
      privilege: "得到五个邀请名额。",
    },
    {
      id: 9,
      name: "Stage Master",
      nameAka: ["Nexus Master"],
      interval: "P100W",
      downloaded: "3TB",
      seedingBonus: 1000000,
      ratio: 4.55,
      isKept: true,
      privilege: "得到十个邀请名额。",
    },
    {
      id: 100,
      groupType: "vip",
      name: "VIP",
    },
    {
      id: 200,
      groupType: "manager",
      name: "Retiree",
    },
    {
      id: 201,
      groupType: "manager",
      name: "Uploader",
    },
    {
      id: 202,
      groupType: "manager",
      name: "Team Leader",
    },
    {
      id: 203,
      groupType: "manager",
      name: "Moderator",
    },
    {
      id: 204,
      groupType: "manager",
      name: "Administrator",
    },
    {
      id: 205,
      groupType: "manager",
      name: "Sysop",
    },
    {
      id: 206,
      groupType: "manager",
      name: "Staff Lead",
    },
  ],
};

export default class StageAbove extends PrivateSite {
  private apiToken?: string;

  /**
   * 浏览器登录态 Cookie 通过 GET /session/token 换取 API Bearer Token。
   * 调用 super.request 以避免再次进入本类对 /api 的分支。
   */
  private async getApiToken(force: boolean = false): Promise<string> {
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
    const url = `${axiosConfig.url ?? ""}`;
    if (url.startsWith("/api/")) {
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

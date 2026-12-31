/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/cangbaoge.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/cangbaoge.json
 * @PTMDefinitions https://github.com/JustLookAtNow/pt_mate/blob/master/assets/sites/cbg.json
 *
 * 藏宝阁已迁移至自研系统，提供与 M-Team 相同的 mTorrent JSON API 契约
 * （x-api-key 鉴权，api 子域名），因此本定义走 API，不再抓取 NexusPHP 页面。
 * 用户需在站点「个人主页 → 安全设置 → API Token」创建 Token 并填入 PTD 站点设置。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import type { ILevelRequirement, ISiteMetadata, ITorrent, ITorrentTag } from "../types";
import PrivateSite from "../schemas/AbstractPrivateSite.ts";

const siteCategory: { value: string; name: string }[] = [
  { value: "401", name: "电影" },
  { value: "402", name: "剧集" },
  { value: "403", name: "短剧" },
  { value: "404", name: "动画" },
  { value: "405", name: "动漫" },
  { value: "406", name: "儿童" },
  { value: "407", name: "综艺" },
  { value: "408", name: "纪录" },
  { value: "409", name: "音乐" },
  { value: "410", name: "书籍" },
];

// profile 接口返回的 level 为英文键，映射为站内中文等级名（与 levelRequirements 一致）
const levelNameMap: Record<string, { id: number; name: string }> = {
  Peasant: { id: 0, name: "待改善" },
  User: { id: 1, name: "新手" },
  "Power User": { id: 2, name: "进阶用户" },
  Elite: { id: 3, name: "资深用户" },
  Crazy: { id: 4, name: "精英用户" },
  Insane: { id: 5, name: "核心用户" },
  Veteran: { id: 6, name: "元老用户" },
  Extreme: { id: 7, name: "长老用户" },
  Ultimate: { id: 8, name: "宗师用户" },
  "Nexus Master": { id: 9, name: "殿堂尊者" },
};

const levelRequirements: ILevelRequirement[] = [
  { id: 0, name: "待改善", privilege: "分享率过低，需改善。" },
  { id: 1, name: "新手", privilege: "新用户的默认级别。" },
  { id: 2, name: "进阶用户", interval: "P2W", uploaded: "50GB", ratio: 1.05, privilege: "首次升级得到1个邀请名额。" },
  { id: 3, name: "资深用户", interval: "P6W", uploaded: "250GB", ratio: 1.2, privilege: "首次升级得到1个邀请名额。" },
  { id: 4, name: "精英用户", interval: "P12W", uploaded: "1TB", ratio: 1.5, privilege: "首次升级得到2个邀请名额。" },
  { id: 5, name: "核心用户", interval: "P26W", uploaded: "2.5TB", ratio: 2, privilege: "首次升级得到2个邀请名额。" },
  { id: 6, name: "元老用户", interval: "P52W", uploaded: "5TB", ratio: 2.5, privilege: "首次升级得到3个邀请名额。" },
  { id: 7, name: "长老用户", interval: "P78W", uploaded: "8TB", ratio: 3, privilege: "首次升级得到3个邀请名额。" },
  { id: 8, name: "宗师用户", interval: "P104W", uploaded: "12TB", ratio: 4, privilege: "首次升级得到5个邀请名额。" },
  { id: 9, name: "殿堂尊者", interval: "P156W", uploaded: "20TB", ratio: 5, isKept: true, privilege: "首次升级得到5个邀请名额。" },
];

function extractTorrentIdFromUrl(url: string): string | undefined {
  return url.match(/(?:#\/detail\/|\/detail\/|details\.php\?id=)(\d+)/)?.[1];
}

export const siteMetadata: ISiteMetadata = {
  version: 2,
  lang: "zh-CN",

  id: "cbg",
  name: "藏宝阁",
  aka: ["藏宝阁", "cbg", "CangBaoGe"],
  tags: ["综合", "影视"],
  description: "开启藏宝阁，解锁你的光影世界，分享每一份热爱！",
  timezoneOffset: "+0800",

  collaborator: ["slove"],

  type: "private",
  schema: "mTorrent",

  urls: ["https://cangbao.ge/"],

  category: [
    {
      name: "分类",
      key: "categories",
      keyPath: "data",
      options: siteCategory,
      cross: { mode: "brackets" },
    },
    {
      name: "促销",
      key: "discount",
      keyPath: "data",
      options: [
        { name: "普通", value: "NORMAL" },
        { name: "30%", value: "PERCENT_30" },
        { name: "50%", value: "PERCENT_50" },
        { name: "免费", value: "FREE" },
        { name: "2X", value: "_2X" },
        { name: "2X 50%", value: "_2X_PERCENT_50" },
        { name: "2X免费", value: "_2X_FREE" },
      ],
      cross: false,
    },
  ],

  search: {
    keywordPath: "data.keyword",
    requestConfig: {
      method: "POST",
      url: "/api/torrent/search",
      responseType: "json",
      data: {
        pageNumber: 1,
        pageSize: 100,
      },
    },
    selectors: {
      rows: { selector: "data.data" },
      id: { selector: "id" },
      title: { selector: "name" },
      subTitle: { selector: "smallDescr" },
      cover: { selector: "imageList.0" },
      url: { selector: "id", filters: [{ name: "prepend", args: ["/#/detail/"] }] },
      // link: 不返回，在 class 中通过 genDlToken 单独构造
      time: { selector: "createdDate", filters: [{ name: "parseTime" }] },
      size: { selector: "size", filters: [{ name: "parseNumber" }] },
      seeders: { selector: "status.seeders", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "status.leechers", filters: [{ name: "parseNumber" }] },
      completed: { selector: "status.timesCompleted", filters: [{ name: "parseNumber" }] },
      comments: { selector: "comments", filters: [{ name: "parseNumber" }] },
      author: { selector: "author" },
      category: {
        selector: "category",
        filters: [(query: string) => siteCategory.find((c) => c.value == query)?.name ?? "Unknown"],
      },
      // tags 交由 parseTorrentRowForTags 处理（促销系数）
    },
  },

  userInfo: {
    pickLast: ["id", "name", "joinTime"],
    process: [
      {
        requestConfig: { url: "/api/member/profile", method: "POST", responseType: "json" },
        selectors: {
          id: { selector: "data.id", filters: [{ name: "parseNumber" }] },
          name: { selector: "data.username" },
          joinTime: { selector: "data.createdDate", filters: [{ name: "parseTime" }] },
          uploaded: { selector: "data.memberCount.uploaded", filters: [{ name: "parseNumber" }] },
          downloaded: { selector: "data.memberCount.downloaded", filters: [{ name: "parseNumber" }] },
          levelName: {
            selector: "data.level",
            filters: [(level: string) => levelNameMap[level]?.name ?? level],
          },
          levelId: {
            selector: "data.level",
            filters: [(level: string) => levelNameMap[level]?.id ?? 1],
          },
          bonus: { selector: "data.memberCount.bonus", filters: [{ name: "parseNumber" }] },
          messageCount: { selector: "data.memberStatus.unreadMessages", filters: [{ name: "parseNumber" }] },
          lastAccessAt: { selector: "data.lastModifiedDate", filters: [{ name: "parseTime" }] },
        },
      },
      {
        requestConfig: { url: "/api/tracker/myPeerStatus", method: "POST", responseType: "json" },
        selectors: {
          seeding: { selector: "data.seedingCount", filters: [{ name: "parseNumber" }] },
          seedingSize: { selector: "data.seedingSize", filters: [{ name: "parseNumber" }] },
          leeching: { selector: "data.leechingCount", filters: [{ name: "parseNumber" }] },
        },
      },
      {
        requestConfig: { url: "/api/tracker/mybonus", method: "POST", responseType: "json" },
        selectors: {
          bonusPerHour: { selector: "data.bonusPerHour", filters: [{ name: "parseNumber" }] },
        },
      },
    ],
  },

  detail: {
    urlPattern: ["#/detail/\\d+", "details\\.php\\?id=\\d+"],
    selectors: {
      id: {
        selector: ":self",
        elementProcess: (element: Document) => {
          return extractTorrentIdFromUrl(element.URL) ?? element.URL;
        },
      },
      link: { text: "" },
    },
  },

  levelRequirements,

  userInputSettingMeta: [
    {
      name: "token",
      label: "Token",
      hint: "在藏宝阁 个人主页 → 安全设置 → API Token 创建后填入此处",
      required: true,
    },
  ],
} as const;

interface ICbgRawTorrent {
  id: string;
  createdDate: string;
  name: string;
  smallDescr: string;
  category: string;
  size: string;
  imageList: string[];
  comments: string;
  author: string;
  authorId: string;
  status: {
    discount: string;
    discountEndTime: string | null;
    seeders: string;
    leechers: string;
    timesCompleted: string;
    toppingLevel: number;
  };
}

interface ICbgRawResp<D> {
  code: string;
  data: D;
  message: string;
}

/**
 * 藏宝阁站点类，交互通过 mTorrent API 进行（api 子域名 + x-api-key）
 */
export default class CangBaoGe extends PrivateSite {
  get normalizedSiteUrl(): string {
    try {
      const siteUrl = new URL(this.url);
      siteUrl.hash = "";
      siteUrl.search = "";
      siteUrl.pathname = "/";
      return siteUrl.toString();
    } catch {
      return this.url;
    }
  }

  // API 走 api. 子域名（api.cangbao.ge），与站点页域名分离
  get apiBaseUrl(): string {
    try {
      const apiUrl = new URL(this.normalizedSiteUrl);
      const hostParts = apiUrl.hostname.split(".");
      if (hostParts.length > 2) {
        hostParts[0] = "api";
      } else {
        hostParts.unshift("api");
      }
      apiUrl.hostname = hostParts.join(".");
      return apiUrl.toString();
    } catch {
      return this.normalizedSiteUrl.replace(/(.+?)\./, "https://api.");
    }
  }

  private buildConfiguredDetailUrl(torrentId: string | number): string {
    return `${this.normalizedSiteUrl}#/detail/${torrentId}`;
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    axiosConfig.baseURL = this.apiBaseUrl;
    axiosConfig.method = "POST";
    axiosConfig.responseType = "json";
    axiosConfig.headers = {
      ...axiosConfig.headers,
      "x-api-key": this.userConfig.inputSetting!.token ?? "",
      origin: this.normalizedSiteUrl,
    };

    return super.request<T>(axiosConfig, checkLogin);
  }

  protected override loggedCheck(raw: AxiosResponse<ICbgRawResp<any>>): boolean {
    return raw.data?.message === "SUCCESS";
  }

  protected override fixLink(uri: string, requestConfig: AxiosRequestConfig): string {
    return super.fixLink(uri, { ...requestConfig, baseURL: this.normalizedSiteUrl });
  }

  public override async transformDetailPage(doc: Document): Promise<ITorrent> {
    const torrent = await super.transformDetailPage(doc);
    const torrentId = torrent.id || extractTorrentIdFromUrl(doc.URL);

    if (torrentId) {
      torrent.id = String(torrentId);
      torrent.url = this.buildConfiguredDetailUrl(torrent.id);
      torrent.link ||= torrent.url;
    }

    return torrent;
  }

  /**
   * 站点促销枚举 → 量系数：FREE/_2X_FREE 下载 0、PERCENT_50/_2X_PERCENT_50 下载 0.5、
   * PERCENT_30 下载 0.3；_2X/_2X_FREE/_2X_PERCENT_50 上传 2，其余按正常 1 计。
   */
  private mapDiscountToFactors(discount?: string | null): { download: number; upload: number } {
    const normalized = (discount ?? "NORMAL").toUpperCase();
    const upload = /^_?2X/.test(normalized) ? 2 : 1;
    const base = normalized.replace(/^_?2X_?/, "");

    const download = base === "FREE" ? 0 : base === "PERCENT_50" ? 0.5 : base === "PERCENT_30" ? 0.3 : 1;
    return { download, upload };
  }

  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: ICbgRawTorrent,
  ): Partial<ITorrent> {
    const factors = this.mapDiscountToFactors(row.status?.discount ?? "NORMAL");
    torrent.downloadVolumeFactor = factors.download;
    torrent.uploadVolumeFactor = factors.upload;

    const tags: ITorrentTag[] = [];
    if (row.status?.toppingLevel) {
      tags.push({ name: "置顶" });
    }
    torrent.tags = tags;
    return torrent;
  }

  // 本站无 queryHistory 接口，不覆写 transformSearchPage（不返回下载进度状态）。

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    if (!torrent.id) {
      const torrentId = [torrent.link, torrent.url]
        .map((candidate) => (candidate ? extractTorrentIdFromUrl(candidate) : undefined))
        .find(Boolean);

      if (torrentId) {
        torrent.id = torrentId;
      }
    }

    if (!torrent.id) {
      throw new Error("Unable to resolve cangbao.ge torrent ID");
    }

    const { data } = await this.request<ICbgRawResp<string>>({
      method: "POST",
      url: "/api/torrent/genDlToken",
      data: { id: torrent.id },
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data.data;
  }
}

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/speedapp.yml
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/speedapp.io/config.json
 *
 * SpeedApp —— 罗马尼亚私有综合站（MOVIES / TV / GENERAL）。
 *
 * 2026-12-22 Jackett 将旧的 `SpeedApp.cs`（HTML 抓取）移除并改为 Torznab API；
 * 本定义搜索按最新 `speedapp.yml` 改走 `/rss/torznab/api`，
 * 同时保留站内既有的自定义用户信息（userInfo / getUserInfoResult）与等级要求（levelRequirements）。
 * `apikey` 为 https://speedapp.io/feeds 的 RSS feeds /「Connect a client」中的 Torznab API Key。
 * 字段、分类与参数取自 Jackett；本机无有效账号 API Key，未做真机搜索验证。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import type { ISearchCategoryOptions, ISiteMetadata, IUserInfo, TLevelId } from "../types.ts";
import PrivateSite from "../schemas/AbstractPrivateSite.ts";
import {
  SchemaMetadata as TorznabSchemaMetadata,
  parseTorznabApiError,
  parseTorznabSize,
  torznabCategoryName,
} from "../schemas/Torznab.ts";
import { EResultParseStatus, NoUserInputError } from "../types.ts";

// /profile/menu-stats 片段会根据站点语言翻译 title 属性，这里同时保留中英文，
// 并在其后附加按片段内顺序定位的兜底选择器（见下方 userInfo.process）。
const bonusTrans: string[] = ["Bonus points", "奖励积分"];
const seedingTrans: string[] = ["Currently seeding torrents", "目前正在播种种子"];
const leechingTrans: string[] = ["Currently leeching torrents", "目前正在窃取种子"];
const averageSeedingTimeTrans: string[] = ["Average seed time", "平均种子时间"];
const uploadedTrans: string[] = ["Uploaded", "已上传"];
const downloadedTrans: string[] = ["Downloaded", "已下载"];

/**
 * 顶栏 `data-app-user-value` 属性里是服务端下发的整串用户 JSON（含入站时间、最近访问时间等），
 * 无法再用 CSS 选择器取子字段，这里按 key 用正则抠出时间并转成时间戳。
 */
const parseUserJsonTime =
  (key: string) =>
  (value: string): number | undefined => {
    const matched = new RegExp(`"${key}":"([^"]+)"`).exec(String(value ?? ""));
    return matched ? Date.parse(matched[1]) : undefined;
  };

/** 同上，从用户 JSON 里取数值字段（用户 id 等） */
const parseUserJsonNumber =
  (key: string) =>
  (value: string): number | undefined => {
    const matched = new RegExp(`"${key}":(\\d+)`).exec(String(value ?? ""));
    return matched ? Number(matched[1]) : undefined;
  };

// 取自 Jackett speedapp.yml 的 categorymappings（其注释注明来自 torznab?t=caps）
const CATEGORIES: ISearchCategoryOptions[] = [
  { name: "Movies", value: 2000 },
  { name: "Movies/SD", value: 2030 },
  { name: "Movies/HD", value: 2040 },
  { name: "Movies/UHD", value: 2045 },
  { name: "Movies/BluRay", value: 2050 },
  { name: "Movies/DVD", value: 2070 },
  { name: "Audio", value: 3000 },
  { name: "Audio/Video", value: 3020 },
  { name: "Audio/Lossless", value: 3040 },
  { name: "PC", value: 4000 },
  { name: "PC/Mac", value: 4030 },
  { name: "PC/Mobile-Other", value: 4040 },
  { name: "PC/Games", value: 4050 },
  { name: "TV", value: 5000 },
  { name: "TV/SD", value: 5030 },
  { name: "TV/HD", value: 5040 },
  { name: "TV/UHD", value: 5045 },
  { name: "TV/Sport", value: 5060 },
  { name: "TV/Anime", value: 5070 },
  { name: "TV/Documentary", value: 5080 },
  { name: "XXX", value: 6000 },
  { name: "XXX/UHD", value: 6045 },
  { name: "XXX/Pack", value: 6050 },
  { name: "XXX/ImageSet", value: 6060 },
  { name: "XXX/SD", value: 6080 },
  { name: "Books", value: 7000 },
  { name: "Books/EBook", value: 7020 },
  { name: "Other", value: 8000 },
];

const categoryName = torznabCategoryName(CATEGORIES);

export const siteMetadata: ISiteMetadata = {
  version: 2,
  lang: "ro-RO",
  id: "speedapp",
  name: "SpeedApp",
  description: "SpeedApp is a ROMANIAN Private Torrent Tracker for MOVIES / TV / GENERAL",
  tags: ["影视", "综合"],
  timezoneOffset: "+0300",

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["uggcf://fcrrqncc.vb/"],

  legacyUrls: ["uggcf://vprgbeerag.bet/", "uggcf://fprarsm.zr/", "uggcf://h-gbeeragf.eb/", "uggcf://zlkm.rh/"],

  noLoginAssert: {
    matchSelectors: [
      // 未登录时站点会给出登录表单（/login），以表单元素作为兜底判断
      "form input[name='email'][type='email']",
      "input#remember_me[name='_remember_me']",
    ],
  },

  // Jackett requestDelay: 2.1（秒）
  requestDelay: 2100,

  userInputSettingMeta: [
    {
      name: "apikey",
      label: "API Key",
      hint: "必填。登录 SpeedApp 后在 https://speedapp.io/feeds 的 RSS feeds 页面，从「Connect a client」复制 Torznab API Key（非 passkey）",
      required: true,
    },
  ],

  category: [
    {
      name: "分类",
      key: "cat",
      // Jackett: cat = join(Categories, ",")
      options: CATEGORIES,
      cross: { mode: "comma" },
    },
  ],

  search: {
    ...TorznabSchemaMetadata.search,
    requestConfig: {
      ...TorznabSchemaMetadata.search.requestConfig,
      url: "/rss/torznab/api",
      params: {
        t: "search",
        limit: 100,
      },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ keywords, requestConfig }) => {
          requestConfig!.params ??= {};
          requestConfig!.params.t = "movie";
          requestConfig!.params.imdbid = keywords;
          delete requestConfig!.params.q;
          return requestConfig!;
        },
      },
    },
    selectors: {
      ...TorznabSchemaMetadata.search.selectors,
      id: { selector: "[name=infohash]", attr: "value" },
      infoHash: { selector: "[name=infohash]", attr: "value" },
      category: {
        selector: "[name=category]",
        attr: "value",
        filters: [categoryName],
      },
      // Jackett 的 size 字段取 RSS <size> 元素（而非 <torznab:attr name="size">）
      size: { selector: "size", filters: [parseTorznabSize] },
      // Jackett 的 leechers 字段取 [name=peers]
      leechers: { selector: "[name=peers]", attr: "value" },
    },
  },
  userInfo: {
    pickLast: ["name", "joinTime"],
    process: [
      {
        // 2026-11 站点改版：个人资料页正文改为 Vue 单页应用（`/profile` 只下发挂载壳，
        // 上传量 / 下载量等由前端再请求接口渲染），服务端仅保留顶栏用户菜单。
        // 因此这里只取顶栏仍由服务端渲染的用户名与等级。
        requestConfig: {
          url: "/profile",
          responseType: "document",
        },
        selectors: {
          name: { selector: ".app-user-menu .fw-bold a[href='/profile']" },
          // 用户 id 也只在页面下发的用户 JSON 里，供下面的成员接口使用
          id: {
            selector: "[data-app-user-value]",
            attr: "data-app-user-value",
            filters: [parseUserJsonNumber("id")],
          },
          // 未读通知数改由 Vue 组件下发，但计数仍由服务端写进组件的 props 属性里
          messageCount: {
            selector: "[data-symfony--ux-vue--vue-component-value='Base/TopBarNotifications']",
            attr: "data-symfony--ux-vue--vue-props-value",
            filters: [{ name: "replace", args: [/^.*?"count":(\d+).*$/s, "$1"] }, { name: "parseNumber" }],
          },
          levelName: {
            selector: ".app-user-menu .d-flex.flex-column > .text-muted",
            filters: [{ name: "trim" }],
          },
          // 入站时间 / 最近访问时间在页面服务端下发的用户 JSON 里（`createdAt` / `lastAccess`）
          joinTime: {
            selector: "[data-app-user-value]",
            attr: "data-app-user-value",
            filters: [parseUserJsonTime("createdAt")],
          },
          lastAccessAt: {
            selector: "[data-app-user-value]",
            attr: "data-app-user-value",
            filters: [parseUserJsonTime("lastAccess")],
          },
          // 上传权限需要申请
          uploads: {
            text: 0,
          },
        },
      },
      {
        // 顶栏用户统计仍由 /profile/menu-stats 以服务端片段下发（改版后前端打开菜单时才拉取），
        // 上传 / 下载 / 积分 / 做种数等数值统一从这里取。
        // 各统计块无稳定 id，故先按 title（站点语言）定位，再以片段内顺序兜底；
        // 顺序见 https://speedapp.io/profile/menu-stats：上传(1) 下载(2) 比率(3) 积分(4)
        // 时魔(5) 邀请(6) 做种(7) 下载中(8) 可连接(9) 平均做种(10) 待做种(11) H&R(12)
        // 免费令牌(13) 双倍令牌(14)。比率不取（下载量为 0 时站点显示 `Inf.`，交由前端用
        // uploaded/downloaded 计算即可）。
        requestConfig: {
          url: "/profile/menu-stats",
          responseType: "document",
        },
        selectors: {
          uploaded: {
            selector: [
              ...uploadedTrans.map((x) => `a[href='/snatch/seeding'][title='${x}']`),
              "div.col-4:nth-child(1) a",
            ],
            filters: [{ name: "parseSize" }],
          },
          downloaded: {
            selector: [
              ...downloadedTrans.map((x) => `a[href='/snatch/leeching'][title='${x}']`),
              "div.col-4:nth-child(2) a",
            ],
            filters: [{ name: "parseSize" }],
          },
          bonus: {
            selector: [...bonusTrans.map((x) => `a[href='/shop'][title='${x}']`), "div.col-4:nth-child(4) a"],
            filters: [{ name: "replace", args: [/[,|\s]/g, ""] }, { name: "parseNumber" }],
          },
          bonusPerHour: {
            selector: "a[href='/points']",
            filters: [{ name: "parseNumber" }],
          },
          invites: {
            selector: "a[href='/invite']",
            filters: [{ name: "parseNumber" }],
          },
          seeding: {
            selector: [
              ...seedingTrans.map((x) => `a[href='/snatch/seeding'][title='${x}']`),
              "div.col-4:nth-child(7) a",
            ],
            filters: [{ name: "parseNumber" }],
          },
          leeching: {
            selector: [
              ...leechingTrans.map((x) => `a[href='/snatch/leeching'][title='${x}']`),
              "div.col-4:nth-child(8) a",
            ],
            filters: [{ name: "parseNumber" }],
          },
          averageSeedingTime: {
            selector: [
              ...averageSeedingTimeTrans.map((x) => `a[href='/snatch/seeding'][title='${x}']`),
              "div.col-4:nth-child(10) a",
            ],
            filters: [{ name: "replace", args: ["个", ""] }, { name: "parseDuration" }],
          },
          hnrUnsatisfied: {
            selector: "a[href='/snatch/need-seed']",
            filters: [{ name: "parseNumber" }],
          },
          hnrPreWarning: {
            selector: "a[href='/snatch/hit-and-run']",
            filters: [{ name: "parseNumber" }],
          },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 1,
      name: "Peasant",
      nameAka: ["农民"],
    },
    {
      id: 2,
      name: "User",
      nameAka: ["用户"],
      interval: "P30D",
      uploaded: "25GB",
      ratio: 1.05,
      privilege: "Can invite other people.",
    },
    {
      id: 3,
      name: "Power User",
      nameAka: ["超级用户"],
      interval: "P90D",
      uploaded: "200GB",
      ratio: 2,
      privilege: "Can make requests.",
    },
    {
      id: 4,
      name: "Elite User",
      nameAka: ["精英用户"],
      interval: "P180D",
      uploaded: "1TB",
      ratio: 3,
      privilege: "Can be chosen as Hyperseeders (immune to HnR).",
    },
    {
      id: 5,
      name: "Xtreme User",
      nameAka: ["极端用户"],
      interval: "P12M",
      uploaded: "5TB",
      ratio: 4,
      privilege: "Same privileges as Elite User.",
    },
    {
      id: 6,
      name: "Super User",
      nameAka: ["超级用户"],
      interval: "P2Y",
      uploaded: "20TB",
      ratio: 5,
      privilege: "Same privileges as Elite User.",
    },
    {
      id: 7,
      name: "Legend User",
      nameAka: ["传奇用户"],
      interval: "P6Y",
      uploaded: "100TB",
      ratio: 6,
      privilege: "Same privileges as Elite User.",
    },
    {
      id: 8,
      name: "VIP",
      nameAka: ["贵宾"],
      groupType: "vip",
      privilege: "Same privileges as Elite User, immune to automated HnR warnings.",
    },
  ],
};

export default class SpeedApp extends PrivateSite {
  /**
   * 2026-11 改版后，做种体积等统计只由成员接口 `/api/members/{id}` 返回（个人页正文不再服务端渲染）。
   * 该接口与页面共用登录会话（页面下发的 api token 为 null），这里用同一会话补取；
   * 接口异常时不阻塞其它字段，保留超类解析结果。
   */
  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    const userInfo = await super.getUserInfoResult(lastUserInfo);

    if (userInfo.status === EResultParseStatus.success && userInfo.id) {
      try {
        const { data } = await this.request<any>(
          {
            url: `/api/members/${userInfo.id}`,
            responseType: "json",
            headers: { Accept: "application/ld+json, application/json" },
          },
          false, // JSON 接口失败时只跳过本步，不做登录态断言
        );
        if (typeof data?.seeding?.size === "number") {
          userInfo.seedingSize = data.seeding.size;
        }
        if (typeof data?.uploads === "number") {
          userInfo.uploads = data.uploads;
        }
      } catch (e) {
        // 接口不可用时只缺做种体积 / 发布数，上传下载等仍来自 /profile 与 menu-stats
        console.debug(e);
      }
    }

    return userInfo;
  }

  protected override guessUserLevelId(userInfo: IUserInfo): TLevelId {
    if (userInfo.levelName === "超级用户" && typeof userInfo.uploaded === "number") {
      // 区分 SpeedApp 中同名中文级别的特征，Super User (20TB) vs Power User (200GB)
      const uploadedTB = userInfo.uploaded / (1024 * 1024 * 1024 * 1024);
      if (uploadedTB >= 20) {
        return 6; // Super User
      } else {
        return 3; // Power User
      }
    }
    return super.guessUserLevelId(userInfo);
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    if (`${axiosConfig.url ?? ""}`.includes("/rss/torznab/api")) {
      const apikey = this.userConfig.inputSetting?.apikey?.trim();
      if (!apikey) {
        throw new NoUserInputError("API Key");
      }
      axiosConfig.params = { ...axiosConfig.params, apikey };
    }

    return super.request<T>(axiosConfig, checkLogin);
  }

  protected override loggedCheck(raw: AxiosResponse): boolean {
    if (`${raw.config?.url ?? ""}`.includes("/rss/torznab/api")) {
      const apiError = parseTorznabApiError(raw.data);
      if (apiError) {
        const detail = apiError.description ? `${apiError.code} ${apiError.description}` : `${apiError.code}`;
        if (apiError.code >= 100 && apiError.code < 200) {
          throw new NoUserInputError(`API Key (${detail})`);
        }
        throw Error(`Torznab API error: ${detail}`);
      }
      if (raw.status === 401 || raw.status === 403) {
        throw new NoUserInputError("API Key");
      }
    }

    return super.loggedCheck(raw);
  }
}

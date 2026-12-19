/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/SpeedApp.cs
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/speedapp.io/config.json
 */
import type {
  ISiteMetadata,
  ISearchEntryRequestConfig,
  ISearchInput,
  ISearchResult,
  ITorrent,
  IUserInfo,
  TLevelId,
} from "../types.ts";
import PrivateSite from "../schemas/AbstractPrivateSite.ts";
import { buildCategoryOptionsFromDict } from "../utils.ts";
import { EResultParseStatus, NoTorrentsError } from "../types.ts";

const ignoredSearchTerms = new Set(["the", "and", "for", "with", "from", "into", "onto", "in", "of", "on"]);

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

const categoryMapXXX: Record<number, string> = {
  15: "XXX Movies",
  47: "XXX DVD",
  48: "XXX HD",
  49: "XXX Images",
  50: "XXX Packs",
  51: "XXX SD",
};

const categoryMapNormal: Record<number, string> = {
  38: "Movie Packs",
  10: "Movies: SD",
  35: "Movies: SD Ro",
  8: "Movies: HD",
  29: "Movies: HD Ro",
  7: "Movies: DVD",
  2: "Movies: DVD Ro",
  17: "Movies: BluRay",
  24: "Movies: BluRay Ro",
  59: "Movies: Ro",
  57: "Movies: 4K (2160p) Ro",
  61: "Movies: 4K (2160p)",
  41: "TV Packs",
  66: "TV Packs Ro",
  45: "TV Episodes",
  46: "TV Episodes Ro",
  43: "TV Episodes HD",
  44: "TV Episodes HD Ro",
  60: "TV Ro",
  11: "Games: PC-ISO",
  52: "Games: Console",
  1: "Applications",
  14: "Applications: Linux",
  37: "Applications: Mac",
  19: "Applications: Mobile",
  62: "TV Cartoons",
  3: "TV Anime / Hentai",
  6: "E-books",
  5: "Music",
  64: "Music Video",
  18: "Images",
  22: "TV Sports",
  58: "TV Sports Ro",
  9: "TV Documentary",
  63: "TV Documentary Ro",
  65: "Tutorial",
  67: "Miscellaneous",
};

const categoryMap = { ...categoryMapNormal, ...categoryMapXXX };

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

  // 这里除了 categories 其它均为自定义 key，需要在自定义站点方法中统一处理
  category: [
    {
      name: "搜索入口",
      key: "#url",
      options: [
        { name: "综合", value: "/browse" },
        { name: "成人", value: "/adult" },
      ],
    },
    {
      name: "Categories",
      key: "categories_normal",
      notes: "请先设置分类入口为“综合”！请勿与 成人 区类别同时选择！",
      options: buildCategoryOptionsFromDict(categoryMapNormal),
      cross: { key: "categories", mode: "brackets" },
    },
    {
      name: "Categories (Adult)",
      key: "categories_xxx",
      notes: "请先设置分类入口为“成人”！请勿与 综合 区类别同时选择！",
      options: buildCategoryOptionsFromDict(categoryMapXXX),
      cross: { key: "categories", mode: "brackets" },
    },
    {
      name: "Resolution",
      key: "resolution",
      options: [
        { name: "SD", value: 1 },
        { name: "720p", value: 3 },
        { name: "1080p", value: 4 },
        { name: "2160p", value: 5 },
        { name: "4320p", value: 6 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "3D",
      key: "3d",
      options: [
        { name: "3D", value: 44 },
        { name: "SBS", value: 45 },
        { name: "Top-Down", value: 46 },
        { name: "Anaglyph", value: 47 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "OS",
      key: "os",
      options: [
        { name: "Windows", value: 48 },
        { name: "Linux", value: 49 },
        { name: "MacOS", value: 50 },
        { name: "Android", value: 51 },
        { name: "iOS", value: 52 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Internal",
      key: "internal",
      options: [
        { name: "Internal", value: 43 },
        { name: "EShare", value: 106 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Procedure",
      key: "procedure",
      options: [
        { name: "Encode", value: 40 },
        { name: "Remux", value: 41 },
        { name: "BRRip", value: 42 },
        { name: "CBR", value: 68 },
        { name: "VBR", value: 69 },
        { name: "BDRip", value: 79 },
        { name: "Torent status", value: 103 },
        { name: "Bumped", value: 104 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Audio codec",
      key: "audio",
      options: [
        { name: "MP3", value: 13 },
        { name: "AAC", value: 14 },
        { name: "FLAC", value: 15 },
        { name: "Vorbis", value: 16 },
        { name: "AC3", value: 17 },
        { name: "DTS", value: 18 },
        { name: "DTS-HD", value: 19 },
        { name: "DTS-X", value: 20 },
        { name: "Atmos", value: 21 },
        { name: "True-HD", value: 22 },
        { name: "LPCM", value: 23 },
        { name: "WAVE", value: 24 },
        { name: "ALAC", value: 67 },
        { name: "RealAudio", value: 73 },
        { name: "APE", value: 74 },
        { name: "WMA", value: 75 },
        { name: "EAC3", value: 80 },
        { name: "Opus", value: 101 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Image codec",
      key: "image",
      options: [
        { name: "JPEG", value: 53 },
        { name: "GIF", value: 54 },
        { name: "PNG", value: 55 },
        { name: "WEBP", value: 56 },
        { name: "TIFF", value: 57 },
        { name: "PSD", value: 58 },
        { name: "Vector", value: 59 },
        { name: "PNM", value: 70 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Subtitle",
      key: "subtitle",
      options: [
        { name: "English", value: 25 },
        { name: "Romanian", value: 26 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Console",
      key: "console",
      options: [
        { name: "PS2", value: 60 },
        { name: "PS3", value: 61 },
        { name: "Xbox 360", value: 62 },
        { name: "Wii", value: 63 },
        { name: "PS4", value: 64 },
        { name: "Xbox One", value: 65 },
        { name: "PS5", value: 105 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Dubbing",
      key: "dubbing",
      options: [
        { name: "English", value: 27 },
        { name: "Romanian", value: 28 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Video codec",
      key: "codec",
      options: [
        { name: "XviD", value: 7 },
        { name: "AVC", value: 93 },
        { name: "MPEG4", value: 8 },
        { name: "HEVC", value: 9 },
        { name: "VP8", value: 10 },
        { name: "VP9", value: 11 },
        { name: "VC1", value: 12 },
        { name: "AV1", value: 100 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Source format",
      key: "source",
      options: [
        { name: "CD", value: 29 },
        { name: "DVD", value: 30 },
        { name: "DVD-R", value: 31 },
        { name: "HD-DVD", value: 32 },
        { name: "BluRay", value: 33 },
        { name: "TV", value: 34 },
        { name: "HD", value: 35 },
        { name: "HD TV", value: 36 },
        { name: "CAM", value: 37 },
        { name: "TS", value: 38 },
        { name: "WEB DL", value: 39 },
        { name: "SACD", value: 66 },
        { name: "SCR", value: 71 },
        { name: "Bootleg", value: 72 },
        { name: "SDTV", value: 76 },
        { name: "WEBRip", value: 77 },
        { name: "TVRip", value: 81 },
        { name: "HDTVRip", value: 82 },
        { name: "DVB", value: 84 },
        { name: "SATRip", value: 85 },
        { name: "IPTVRip", value: 86 },
        { name: "VHSRip", value: 87 },
      ],
      cross: { mode: "brackets" },
    },
    {
      name: "Color space",
      key: "colorspace",
      options: [
        { name: "Dolby Vision", value: 94 },
        { name: "HDR", value: 95 },
        { name: "HDR10", value: 96 },
        { name: "HDR10+", value: 98 },
        { name: "SDR", value: 99 },
      ],
      cross: { mode: "brackets" },
    },
  ],

  search: {
    keywordPath: "params.search",
    requestConfig: {
      url: "/browse",
      responseType: "document",
    },
    selectors: {
      rows: { selector: "div.row.mr-0.ml-0.py-3" },
      title: { selector: "div:nth-child(2) > a[href^='/browse/']:first-child" },
      url: { selector: "div:nth-child(2) > a[href^='/browse/']:first-child", attr: "href" },
      link: { selector: "a.btn[href^='/torrents/']", attr: "href" },
      category: {
        selector: "a[href*='?categories']",
        attr: "href",
        filters: [{ name: "split", args: ["=", 1] }, (catID: number) => categoryMap[catID]],
      },
      size: { selector: "> div:nth-child(4)", filters: [{ name: "parseSize" }] },
      comments: { selector: "a[href$='#comments_content']", filters: [{ name: "parseNumber" }] },
      seeders: { selector: "span.text-success", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "span.text-danger", filters: [{ name: "parseNumber" }] },
      completed: { selector: "> div:nth-child(3)", filters: [{ name: "parseNumber" }] },
      time: {
        selector: "> div:nth-child(2)",
        attr: "title",
        filters: [
          { name: "replace", args: [/日/g, " "] },
          { name: "replace", args: [/[年月]/g, "-"] },
          { name: "parseTime" },
        ],
      },
      tags: [
        {
          name: "Free",
          selector: "span.label-success",
        },
        {
          name: "Internal",
          selector: "div[title='Internal']",
          color: "purple",
        },
        {
          name: "2xUp",
          selector: "span:contains('double up')",
        },
      ],
    },
  },

  searchEntry: {
    area_normal: { name: "综合", requestConfig: { url: "/browse" } },
    area_adult: { name: "成人", enabled: false, requestConfig: { url: "/adult" } },
  },

  list: [
    {
      urlPattern: [/\/(browse|internal|adult)(\?.*)?$/],
      mergeSearchSelectors: true,
      selectors: {
        time: {
          selector: "> div:nth-child(2)",
          data: "originalTitle",
          filters: [
            { name: "replace", args: [/日/g, " "] },
            { name: "replace", args: [/[年月]/g, "-"] },
            { name: "parseTime" },
          ],
        },
      },
    },
  ],

  detail: {
    urlPattern: [/\/browse\/\d+\/t\//],
    selectors: {
      title: { selector: "h5.text-emphasis" },
      link: { selector: "a[href^='/torrents/']:first", attr: "href" },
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
  private normalizeSearchText(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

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

  public override async transformSearchPage(doc: Document, searchConfig: ISearchInput): Promise<ITorrent[]> {
    const torrents = await super.transformSearchPage(doc, searchConfig);
    const normalizedKeywords = this.normalizeSearchText(searchConfig.keywords || "");
    const terms = normalizedKeywords.split(" ").filter((term) => term.length > 1 && !ignoredSearchTerms.has(term));

    if (terms.length <= 1) {
      return torrents;
    }

    const filteredTorrents = torrents.filter((torrent) => {
      const title = this.normalizeSearchText([torrent.title, torrent.subTitle].filter(Boolean).join(" "));
      return terms.every((term) => title.includes(term));
    });

    if (filteredTorrents.length === 0) {
      throw new NoTorrentsError();
    }

    return filteredTorrents;
  }

  /**
   * SpeedApp 搜索方法
   * 适配 SpeedApp 高级搜索多个分类共用 tags 参数的情况
   */
  public override async getSearchResult(
    keywords?: string,
    searchEntry: ISearchEntryRequestConfig = {},
  ): Promise<ISearchResult> {
    const params = searchEntry.requestConfig?.params;

    if (params) {
      // 整合自定义 key 的值到同一数组中
      const merged = Object.entries(params)
        .filter(([k, v]) => k !== "categories" && Array.isArray(v))
        .flatMap(([, v]) => v);

      // 删除自定义 key
      Object.keys(params).forEach((k) => {
        if (k !== "categories") {
          delete params[k];
        }
      });

      // tags 为最终的 params key
      params.tags = merged;
    }

    return super.getSearchResult(keywords, searchEntry);
  }

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    const downloadLink = await super.getTorrentDownloadLink(torrent);
    if (downloadLink && !downloadLink.includes("/torrents/")) {
      const { data: detailDocument } = await this.request<Document>({
        url: downloadLink,
        responseType: "document",
      });
      return this.getFieldData(detailDocument, this.metadata.search!.selectors!.link!);
    }

    return downloadLink;
  }
}

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/BeyondHDAPI.cs
 */
import { omit, toMerged } from "es-toolkit";
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import {
  EResultParseStatus,
  ETorrentStatus,
  type ISearchInput,
  type ISiteMetadata,
  type IUserInfo,
  type ITorrent,
  type ITorrentTag,
  NeedLoginError,
  NoUserInputError,
} from "../types";
import PrivateSite from "../schemas/AbstractPrivateSite.ts";
import { buildCategoryOptionsFromList, convertIsoDurationToSeconds } from "../utils";

// Beyond-HD 普通列表页（/torrents）与热门页（/torrents/popular）共用的 DOM 选择器
const bhdListCommonSelectors: NonNullable<ISiteMetadata["list"]>[number]["selectors"] = {
  keywords: {
    selector: ":self",
    elementProcess: (doc: Document) => {
      const input =
        doc.querySelector<HTMLInputElement>("form.form-torrent-search input[name='search']") ??
        doc.querySelector<HTMLInputElement>("input#query");
      const inputVal = input?.value?.trim();
      if (inputVal) return inputVal;
      try {
        return new URL(doc.URL).searchParams.get("search")?.trim() ?? "";
      } catch {
        return "";
      }
    },
  },
  rows: { selector: "div.table-torrents table > tbody > tr:has(a.torrent-name)" },
  id: {
    selector: "a.torrent-name",
    elementProcess: (el: HTMLAnchorElement) => {
      const attrId = el.getAttribute("torrent")?.trim();
      if (attrId && /^\d+$/.test(attrId)) return attrId;
      const href = el.getAttribute("href")?.trim() ?? "";
      const path = href.split(/[?#]/, 1)[0].replace(/\/+$/, "");
      return path.match(/\.(\d+)$/)?.[1] || href;
    },
  },
  title: { selector: "a.torrent-name" },
  url: { selector: "a.torrent-name", attr: "href" },
  link: { selector: "a[href*='/download/']", attr: "href" },
  cover: {
    selector: "img.torrent-poster-img-small",
    attr: "src",
    filters: [(src: string) => (src.includes("/img/person.png") ? "" : src)],
  },
  time: {
    selector: "span.text-age",
    filters: [
      { name: "parseTTL" },
      // 非标准相对时间解析失败时 parseTTL 返回原串，转为空串由基类删除 time，避免 parseTimeWithZone 抛错清空整页
      (val: number | string) => (typeof val === "number" && Number.isFinite(val) ? val : ""),
    ],
  },
  size: {
    selector: "span.text-size",
    filters: [{ name: "parseSize" }],
  },
  author: {
    selector: ["span.font-smaller a.beta-link-hide", "span.font-smaller i.fa-user-secret"],
    text: "N/A",
    elementProcess: (el: HTMLElement) => (el.tagName === "A" ? el.textContent?.trim() || undefined : "ANONYMOUS"),
  },
  category: {
    selector: "td[id^='resulttorrent'] i.torrent-icon",
    attr: "title",
    filters: [(title: string) => title.replace(/\s+Torrent$/i, "").trim()],
  },
  seeders: { selector: ["td.torrent-seeders span[title='Seeders']", "td.torrent-seeders"] },
  leechers: { selector: ["td.torrent-leechers span[title='Leechers']", "td.torrent-leechers"] },
  comments: {
    selector: "span.commenttorrentbuttons span[id^='commenttorrentcount']",
    filters: [{ name: "parseNumber" }],
  },
  status: {
    // 实站核对：BHD 列表页状态图标位于末列直接子 <i>（绿苗 Seeding、粉红下箭头 Not Seeding=下载中、青勾 Snatched、灰叉 Not Snatched）
    selector:
      "td:last-child > i.fa-seedling, td:last-child > i.fa-arrow-down, td:last-child > i.fa-check[title='Snatched'], td:last-child > i.fa-times",
    text: ETorrentStatus.unknown,
    case: {
      "i.fa-seedling": ETorrentStatus.seeding,
      "i.fa-arrow-down": ETorrentStatus.downloading,
      "i.fa-check[title='Snatched']": ETorrentStatus.completed,
    },
  },
  progress: {
    selector: "td:last-child > i.fa-seedling, td:last-child > i.fa-check[title='Snatched']",
    text: 0,
    case: {
      "i.fa-seedling, i.fa-check[title='Snatched']": 100,
    },
  },
  tags: [
    {
      name: "Free",
      selector:
        "span.meta-stat a[href*='free=1'], span.meta-stat a[href*='freeleech=1'], span.meta-stat a[href*='nl=1'], span.meta-stat i.fas.fa-star[title*='100%'], span.meta-stat i.fa-peace[title*='100% Free']",
      color: "blue",
    },
    {
      // Limited UL 仅表示免费下载且上传计分有上限，单独保留非 Free 名称的说明标签避免被 normalizeTorrentPromotion 折叠丢弃
      name: "Limited UL",
      selector: "span.meta-stat a[href*='nl=1'], span.meta-stat i.fa-peace[title*='100% Free']",
      color: "blue-lighten-3",
    },
    {
      name: "75%",
      selector: "span.meta-stat a[href*='dl25=1'], span.meta-stat i.fas.fa-star[title*='25% Free']",
      color: "lime-darken-3",
    },
    {
      name: "50%",
      selector: "span.meta-stat a[href*='dl50=1'], span.meta-stat i.fas.fa-star[title*='50% Free']",
      color: "orange",
    },
    {
      name: "25%",
      selector: "span.meta-stat a[href*='dl75=1'], span.meta-stat i.fas.fa-star[title*='75% Free']",
      color: "purple",
    },
    {
      name: "可退款",
      selector: "span.meta-stat a[href*='refund=1'], span.meta-stat i.fa-percentage[title='Refundable']",
      color: "gray",
    },
    {
      name: "Rescue",
      selector: "span.meta-stat a[href*='rescue=1'], span.meta-stat i.fa-life-ring[title='Rescuable']",
    },
    {
      name: "Rewind",
      selector: "span.meta-stat a[href*='rewind=1'], span.meta-stat i.fa-popcorn[title='Rewind']",
    },
    {
      name: "Reboot",
      selector: "span.meta-stat a[href*='reboot=1'], span.meta-stat i.fa-redo[title='Rebootable']",
    },
    {
      name: "完结",
      selector: "a[href*='pack=1'], i.fa-tv-retro[title='TV Pack']",
    },
    {
      // 注意：非匿名上传者的 span.font-smaller 也带 .badge-internal，限定在分类列 td[id^='resulttorrent'] 内的官标/Quality Seal
      name: "官方",
      selector:
        "td[id^='resulttorrent'] span.badge-null.badge-internal, td[id^='resulttorrent'] i[title$='Quality Seal']",
      color: "blue-darken-2",
    },
    {
      name: "置顶",
      selector: "td.bg-pinned, i.fa-thumbtack",
      color: "red",
    },
    {
      // BHD 全站实行 H&R 规则，借由 rows 必有的 a.torrent-name 标记，避免 `*` 全子树遍历
      name: "H&R",
      selector: "a.torrent-name",
      color: "red",
    },
  ],
};

export const siteMetadata: ISiteMetadata = {
  version: 2,
  lang: "en-US",
  id: "beyondhd",
  name: "BeyondHD",
  aka: ["BHD"],
  description:
    "Beyond Your Imagination, BeyondHD is a community-built Movie/TV database." +
    "Every piece of data has been added by our amazing community since 2012.",
  tags: ["电影", "电视剧"],
  timezoneOffset: "+0000",

  collaborator: ["lengmianxia"],

  type: "private",
  schema: "F3NIX",

  urls: ["uggcf://orlbaq-uq.zr/"],

  category: [
    {
      name: "Category",
      key: "categories",
      keyPath: "data",
      options: [
        { name: "Movies", value: "1" },
        { name: "TV", value: "2" },
      ],
      cross: false,
    },
    {
      name: "Type",
      key: "types",
      keyPath: "data",
      options: buildCategoryOptionsFromList([
        ["UHD 100", "UHD 66", "UHD 50", "UHD Remux"],
        ["BD 50", "BD 25", "BD Remux"],
        ["2160p", "1080p", "1080i", "720p", "576p", "540p"],
        ["DVD 9", "DVD 5", "DVD Remux"],
        ["480p", "Other"],
      ]),
      cross: { mode: "comma" },
    },
    {
      name: "Source",
      key: "sources",
      keyPath: "data",
      options: buildCategoryOptionsFromList(["Blu-ray", "HD-DVD", "WEB", "HDTV", "DVD"]),
      cross: { mode: "comma" },
    },
    {
      name: "ReleaseGroup",
      key: "groups",
      keyPath: "data",
      options: buildCategoryOptionsFromList([
        "FraMeSToR",
        "BHDStudio",
        "BeyondHD",
        "RPG",
        "iROBOT",
        "iFT",
        "ZR",
        "MKVULTRA",
      ]),
      cross: { mode: "comma" },
    },
    {
      /**
       * 原先这里的 key 与上面的 Type 分组同为 "types"：types/search.ts:209 明确要求同一站点的搜索大类 key
       * 不得重复 —— 两组合并时后者会覆盖前者的 data.types，而且会向 API 发出无意义的 types=1。
       * 该站 API 里 internal 与 freeleech / promo25 / alive 等一样，既是 torrent 字段也是 must-match 筛选参数
       * （见 Jackett BeyondHDAPI.cs 与 moistari/bhdapi 的 Torrent struct），故取 internal=1。
       * 尚未在站点上实测，改版时请优先复核该参数名。
       */
      name: "Internal",
      key: "internal",
      keyPath: "data",
      options: [{ name: "Yes", value: "1" }],
    },
    {
      name: "Discount",
      key: "discount",
      keyPath: "data",
      options: [
        { name: "Freeleech", value: "freeleech" },
        { name: "Freeleech (Limited)", value: "limited" },
        { name: "25% Promo", value: "promo25" },
        { name: "50% Promo", value: "promo50" },
        { name: "75% Promo", value: "promo75" },
      ],
      cross: { mode: "append", key: "" },
    },
    {
      name: "SpecialDiscount",
      key: "specialDiscount",
      keyPath: "data",
      options: [
        { name: "Refund", value: "refund" },
        { name: "Rescue", value: "rescue" },
        { name: "Rewind", value: "rewind" },
        { name: "Reboot", value: "reboot" },
      ],
      cross: { mode: "append", key: "" },
    },
    {
      name: "Special",
      key: "special",
      keyPath: "data",
      options: [
        { name: "SD", value: "sd" },
        { name: "TV Pack", value: "pack" },
        { name: "Stream Optimized", value: "stream" },
        { name: "h264 codec", value: "h264" },
        { name: "h265 codec", value: "h265" },
      ],
      cross: { mode: "append", key: "" },
    },
    {
      name: "Health",
      key: "health",
      keyPath: "data",
      options: [
        { name: "Alive", value: "alive" },
        { name: "Dying", value: "dying" },
        { name: "Dead", value: "dead" },
        { name: "Reseed", value: "reseed" },
      ],
      cross: { mode: "append", key: "" },
    },
    {
      name: "种子状态",
      key: "seedStatus",
      options: [
        { name: "seeding", value: "seeding" },
        { name: "leeching", value: "leeching" },
        { name: "completed", value: "completed" },
        { name: "incomplete", value: "incomplete" },
        // cross 为 append + key:"" 时参数名取自选项值（types/search.ts:232），故这里必须用该站 API 的
        // 参数名 notdownloaded（Jackett BeyondHDAPI.cs 与 moistari/bhdapi 均为 notdownloaded）；
        // 原先的 notdownload 会被服务端当成未知参数忽略。
        { name: "notdownloaded", value: "notdownloaded" },
      ],
      cross: { mode: "append", key: "" },
    },
    // 该站点提供的搜索参数过多，仅列举常用部分
  ],

  search: {
    skipNonLatinCharacters: true,
    keywordPath: "data.search",
    requestConfig: {
      url: "/api/torrents",
      method: "POST",
      data: {
        action: "search",
      },
      responseType: "json",
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.data?.search) {
            config.data.imdb_id = config.data.search;
            delete config!.data.search;
          }
          return config!;
        },
      },
      tmdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.data?.search) {
            config.data.tmdb_id = config.data.search;
            delete config!.data.search;
          }
          return config!;
        },
      },
    },
    selectors: {
      rows: { selector: "results" },
      id: { selector: "id" },
      title: { selector: "name" },
      // 该站点类似于Unit3D，不提供或者说没有subTitle
      url: { selector: "url" },
      // 不设置 RSSKEY时，推断下载连接
      link: { selector: ["download_url", "url"], filters: [{ name: "replace", args: ["torrents", "download"] }] },
      time: { selector: "created_at", filters: [{ name: "parseTime" }] },
      size: { selector: "size" },
      author: { text: "N/A", selector: "uploaded_by" },
      seeders: { selector: "seeders" },
      leechers: { selector: "leechers" },
      completed: { selector: "times_completed" },
      comments: { text: "N/A" },
      category: { selector: "category" },
      // tags 交由 parseTorrentRowForTags 处理
      ext_imdb: { selector: "imdb_id" },
    },
  },

  list: [
    {
      // /torrents/popular 第 10 列为 Rank 而非完成数，单独匹配以省略 completed 字段
      urlPattern: ["^https?://[^/?#]+/torrents/popular/?(?:[?#].*)?$"],
      mergeSearchSelectors: false,
      selectors: bhdListCommonSelectors,
    },
    {
      urlPattern: ["^https?://[^/?#]+/torrents/?(?:[?#].*)?$"],
      mergeSearchSelectors: false,
      selectors: {
        ...bhdListCommonSelectors,
        completed: { selector: "td.torrent-completes span[title='Times Completed']" },
      },
    },
  ],

  detail: {
    urlPattern: ["/torrents/(.+)\\.(\\d+)"],
    selectors: {
      id: {
        selector: ":self",
        elementProcess: (element: Document) => {
          // 尝试从页面 URL 中获取 ID，例如 /torrent/158672
          const url = element.URL;
          const urlIdMatch = url.match(/\/torrents\/(.+)\.(\d+)/);
          if (urlIdMatch && urlIdMatch[2]) {
            return urlIdMatch[2];
          }

          // 如果两种方式都找不到 ID，则返回 undefined
          return undefined;
        },
      },
      title: {
        selector: ["tr:has(td:first-child:contains('Name')) > td:last-child"],
        switchFilters: {
          "tr:has(td:first-child:contains('Name')) > td:last-child": [
            (element: string) => {
              if (!element) {
                return undefined;
              }

              return element;
            },
          ],
        },
      },
      link: {
        selector: ["a[href*='/download/']"],
        attr: "href",
      },
    },
  },

  userInfo: {
    pickLast: ["name", "id"],
    selectors: {
      // '/'
      name: { selector: ["img.beta-image-avatar"], attr: "title" },
      id: { selector: ["meta[name='secret-id']"], attr: "content" },
      uploaded: { selector: ["ul#beta-stats li a:has(> i.fas.fa-arrow-up)"], filters: [{ name: "parseSize" }] },
      downloaded: { selector: ["ul#beta-stats li a:has(> i.fas.fa-arrow-down)"], filters: [{ name: "parseSize" }] },
      ratio: { selector: ["ul#beta-stats li a:has(> span > i.fas.fa-sync-alt)"], filters: [{ name: "parseNumber" }] },
      bonus: { selector: ["ul#beta-stats li a:has(> i.fas.fa-star)"], filters: [{ name: "parseNumber" }] },
      seeding: { selector: ["ul#beta-stats li a:has(> i.fas.fa-seedling)"], filters: [{ name: "parseNumber" }] },
      hnrUnsatisfied: {
        selector: ["ul#beta-stats li a:has(> i.fas.fa-skull-crossbones)"],
        filters: [{ name: "parseNumber" }],
      },
      // '/users/$user.name$.$user.id$'
      levelName: {
        selector: ["div[style*='margin-left'] a.beta-alert"],
        attr: "title",
      },
      uploads: {
        selector: [".button-right .bhd-block:nth-child(1) .class-highlight"],
        filters: [(text) => text.replace(/,/g, "").match(/\d+/)?.[0] ?? ""],
      },
      leeching: {
        selector: [".button-right .bhd-block:nth-child(2) .bhd-tidbit-icon"],
      },
      snatches: {
        selector: [".button-right .bhd-block:nth-child(4) .bhd-tidbit-icon"],
      },
      trueRatio: {
        selector: ["td.bhd-user-left:contains('Real Ratio') + td span.badge-user"],
      },
      joinTime: {
        selector: ["div.button-holder h5:contains('Member Since: ')"],
        filters: [
          (text: string) => {
            const match = text.match(/Member Since:\s*(\d{4}-\d{2}-\d{2})/);
            return match ? match[1] : text;
          },
          { name: "parseTime", args: ["yyyy-MM-dd"] },
        ],
      },
      lastAccessAt: {
        selector: ["td.bhd-user-left:contains('Last Active') + td .bhd-sub-cell"],
        filters: [
          { name: "split", args: ["(", 0] },
          (text: string) => text.replace(/\s+/g, " ").trim(),
          { name: "parseTime", args: ["EEE, MMM d, yyyy h:mm a"] },
        ],
      },
      seedingSize: {
        selector: ["td.bhd-user-left:contains('Active Seed Size') + td span.badge-user"],
        filters: [{ name: "parseSize" }],
      },
      seedingTime: {
        selector: ["td.bhd-user-left:contains('Total Seedtime') + td span.badge-user"],
        // 该站点提供 "1Y 2M 3D 1h 7m 1s"，需转换至秒存储
        elementProcess: (element: HTMLElement) => {
          const raw = element.textContent?.trim() || "";
          const isoDuration =
            "P" +
            raw
              .replace(/\s+/g, "") // 去除空格: "1Y2M3D1h7m1s"
              .replace(/(\d+[YMD])(\d+[hms])/i, "$1T$2"); // 在时间部分前加T: "P1Y2M3DT1h7m1s"

          return convertIsoDurationToSeconds(isoDuration);
        },
      },
      averageSeedingTime: {
        selector: ["td.bhd-user-left:contains('Average Seedtime') + td span.badge-user"],
        elementProcess: (element: HTMLElement) => {
          const raw = element.textContent?.trim() || "";
          const isoDuration = "P" + raw.replace(/\s+/g, "").replace(/(\d+[YMD])(\d+[hms])/i, "$1T$2");

          return convertIsoDurationToSeconds(isoDuration);
        },
      },
      specialSeedingSize: {
        selector: ["td.bhd-user-left:contains('Special Seed Size') + td span.badge-user"],
        filters: [{ name: "parseSize" }],
      },
      messageCount: {
        text: 0,
        selector: [".beta-alert[title='Private Messages'] .notify"],
        elementProcess: () => 11, // 该站点不提供未读计数，所以有信置11，无信为0
      },
      // '/bp'
      bonusPerHour: {
        selector: [".panel-body.no-padding .hd-table > div:first-child .class-bold"],
        filters: [{ name: "parseNumber" }],
      },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Recruit",
      ratio: 0.25,
      privilege:
        "Can Download; Can rescue 256 GiB per day until 1024 GiB pending completion; Members in this class are capped at receiving 1,000 BP in gifts/tips per member.",
    },
    {
      id: 2,
      name: "User",
      ratio: 0.25,
      uploaded: "50GiB",
      interval: "P14D",
      seedingTime: "P25D",
      snatches: 5,
      privilege:
        "Can Request Reseeds; Can Request Torrents; Can Remove HNRs (with BP); Bypass Upload Moderation; Change Avatar; Can rescue 256 GiB per day until 1024 GiB pending completion.",
    },
    {
      id: 3,
      name: "Member",
      ratio: 0.4,
      uploaded: "400GiB",
      interval: "P1M",
      averageSeedingTime: "P10D",
      seedingTime: "P8M10D",
      snatches: 25,
      privilege:
        "View Workhouse; View Internals; View Staff; View Site Stats; Change Title; Change About; Change Signature; Can rescue 256 GiB per day until 1024 GiB pending completion.",
    },
    {
      id: 4,
      name: "Expert",
      ratio: 0.55,
      uploaded: "800GiB",
      interval: "P3M",
      averageSeedingTime: "P15D",
      seedingTime: "P2Y20D",
      snatches: 50,
      privilege:
        "Send Invites; View Torrent Peers; View Torrent History; Change Profile Cover; Can rescue 512 GiB per day until 2048 GiB pending completion.",
    },
    {
      id: 5,
      name: "Pro",
      ratio: 0.7,
      uploaded: "1.25TiB",
      interval: "P6M",
      averageSeedingTime: "P30D",
      seedingTime: "P4Y11M",
      specialSeedingSize: "500GiB",
      snatches: 60,
      privilege: "View Invite Forum; View Chat History; Can rescue 512 GiB per day until 2048 GiB pending completion.",
    },
    {
      id: 6,
      name: "Elite",
      ratio: 0.85,
      uploaded: "2.5TiB",
      interval: "P9M",
      averageSeedingTime: "P45D",
      seedingTime: "P9Y3M",
      specialSeedingSize: "2TiB",
      snatches: 75,
      privilege:
        "Can rescue 512 GiB per day until 2048 GiB pending completion. Receive 2 FL token(s) for every 30 days this class is retained.",
    },
    {
      id: 7,
      name: "Master",
      ratio: 1,
      uploaded: "8TiB",
      interval: "P1Y",
      averageSeedingTime: "P60D",
      seedingTime: "P41Y1M5D",
      specialSeedingSize: "4TiB",
      snatches: 250,
      privilege:
        "View Torrent Changes; View Movie / TV Edits; Edit Movie / TV Details; Can rescue 768 GiB per day until 2048 GiB pending completion. Receive 2 FL token(s) for every 30 days this class is retained. Receive 25% discount on all downloads.",
    },
    {
      id: 8,
      name: "King",
      ratio: 1.25,
      uploaded: "24TiB",
      interval: "P2Y",
      averageSeedingTime: "P90D",
      seedingTime: "P123Y3M15D",
      specialSeedingSize: "8TiB",
      snatches: 500,
      privilege:
        "Can rescue 768 GiB per day until 3072 GiB pending completion. Receive 2 FL token(s) for every 30 days this class is retained. Receive 50% discount on all downloads.",
    },
    {
      id: 9,
      name: "Emperor",
      ratio: 4,
      uploaded: "96TiB",
      downloaded: "24TiB",
      interval: "P5Y",
      averageSeedingTime: "P180D",
      seedingTime: "P10000Y",
      specialSeedingSize: "48TiB",
      snatches: 10000,
      privilege:
        "Can rescue 2048 GiB per day until 8192 GiB pending completion. Receive 5 FL token(s) for every 30 days this class is retained. Receive 1 invite(s) for every 30 days this class is retained. Receive 100% discount on all downloads.",
    },
    {
      id: 100,
      name: "Pirate",
      groupType: "vip",
      privilege:
        "Bypass Upload Check; Members in this class and above can rescue 1024 GiB per day until 4096 GiB pending completion; Members in this class and above are immune from auto inactivity pruning.",
    },
    { id: 101, name: "Celebrity", groupType: "vip" },
    { id: 102, name: "Legend", groupType: "vip" },
    {
      id: 103,
      name: "Uploader",
      groupType: "vip",
      privilege: "HNR Immune; Receive 100% discount on all downloads.",
    },
    {
      id: 104,
      name: "Internal",
      groupType: "vip",
      privilege: "HNR Immune; Receive 100% discount on all downloads.",
    },
    { id: 200, name: "Moderator", groupType: "manager" },
    { id: 201, name: "Bot", groupType: "manager" },
    { id: 202, name: "SysOp", groupType: "manager" },
  ],

  userInputSettingMeta: [
    {
      name: "apikey",
      label: "API Key（不设置将无法进行搜索）",
      hint: "Find the API keys under your security settings (your profile picture -> my security)",
      required: false,
    },
    {
      name: "rsskey",
      label: "RSS Key",
      hint: "Your personal RSS key (RID) if you wish get download_url without cookies",
      required: false,
    },
  ],
};

interface IBhdRawTorrent {
  id: number;
  name: string;
  folder_name: string;
  info_hash: string;
  size: number;
  uploaded_by: string | null;
  category: string;
  type: string;
  dv: number;
  hdr10: number;
  "hdr10+": number;
  hlg: number;
  audios: string;
  subtitles: string;
  commentary: number;
  description: string;
  mediainfo: number;
  nfo: number;
  seeders: number;
  leechers: number;
  times_completed: number;
  imdb_id: string | null;
  tmdb_id: string | null;
  bhd_rating: number | null;
  tmdb_rating: number | null;
  imdb_rating: number | null;
  year: number;
  exclusive: number;
  internal: number;
  tv_pack: number;
  promo25: number;
  promo50: number;
  promo75: number;
  freeleech: number;
  rewind: number;
  refund: number;
  reboot: number;
  limited: number;
  rescue: number;
  bumped_at: string;
  created_at: string;
  url: string;
  download_url: string | null;
}

interface IBhdSearchRawResp<T> {
  status_code: number;
  page: number;
  results: T;
  total_pages: number;
  total_results: number;
  success: boolean;
}

export default class BeyondHD extends PrivateSite {
  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    let flushUserInfo: IUserInfo = {
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
    };

    if (!this.allowQueryUserInfo) {
      flushUserInfo.status = EResultParseStatus.passParse;
      return flushUserInfo;
    }

    try {
      // 获取基础信息
      flushUserInfo = toMerged(flushUserInfo, await this.getUserBaseInfoFromSite());

      // 获取扩展信息
      if (lastUserInfo !== null && lastUserInfo.name && lastUserInfo.id) {
        flushUserInfo = toMerged(
          flushUserInfo,
          await this.getUserExtendInfoFromDetails(lastUserInfo.name, lastUserInfo.id as string),
        );
      } else {
        flushUserInfo = toMerged(
          flushUserInfo,
          await this.getUserExtendInfoFromDetails(flushUserInfo.name as string, flushUserInfo.id as string),
        );
      }

      // 获取时魔
      flushUserInfo = toMerged(flushUserInfo, await this.getBonusPerHourFromBonus());

      if (this.metadata.levelRequirements && flushUserInfo.levelName && typeof flushUserInfo.levelId === "undefined") {
        flushUserInfo.levelId = this.guessUserLevelId(flushUserInfo as IUserInfo);
      }

      flushUserInfo.status = EResultParseStatus.success;
    } catch (e) {
      flushUserInfo.status = EResultParseStatus.parseError;

      if (e instanceof NeedLoginError) {
        flushUserInfo.status = EResultParseStatus.needLogin;
      }
    }

    return flushUserInfo;
  }

  protected async getUserBaseInfoFromSite(): Promise<Partial<IUserInfo>> {
    const { data: dataDocument } = await this.request<Document>({ url: "/", responseType: "document" }, true);

    return this.getFieldsData(dataDocument, this.metadata.userInfo!.selectors!, ["id", "name"]) as Partial<IUserInfo>;
  }

  protected async getUserExtendInfoFromDetails(userName: string, userId: string): Promise<Partial<IUserInfo>> {
    const { data: dataDocument } = await this.request<Document>({
      url: `/users/${userName}.${userId}`,
      responseType: "document",
    });

    return this.getFieldsData(
      dataDocument,
      this.metadata.userInfo!.selectors!,
      Object.keys(omit(this.metadata.userInfo!.selectors!, ["id", "name"])),
    ) as Partial<IUserInfo>;
  }

  protected async getBonusPerHourFromBonus(): Promise<Partial<IUserInfo>> {
    const { data: dataDocument } = await this.request<Document>({ url: "/bp", responseType: "document" });

    return this.getFieldsData(dataDocument, this.metadata.userInfo!.selectors!, ["bonusPerHour"]) as Partial<IUserInfo>;
  }

  public override async request<T>(axiosConfig: AxiosRequestConfig, checkLogin = true): Promise<AxiosResponse<T>> {
    if (axiosConfig.url === "/api/torrents") {
      const apikey = this.userConfig.inputSetting?.apikey;
      if (!apikey) {
        throw new NoUserInputError("API Key"); // 未填写 API Key 时直接拦截，避免搜索被误判为需要登录
      }
      const rsskey = this.userConfig.inputSetting?.rsskey ?? "";
      axiosConfig.url = `/api/torrents/${apikey}`;
      axiosConfig.data = { ...axiosConfig.data, rsskey: `${rsskey}` };
    }
    return await super.request<T>(axiosConfig, checkLogin);
  }

  protected override loggedCheck(raw: AxiosResponse<IBhdSearchRawResp<any>>): boolean {
    const isApiResp = raw.config.url?.startsWith("/api") ?? false;
    if (isApiResp) {
      return raw.data?.success === true && raw.data?.status_code === 1;
    }
    return super.loggedCheck(raw);
  }

  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: Element | IBhdRawTorrent,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    if (row instanceof Element) {
      return super.parseTorrentRowForTags(torrent, row, searchConfig);
    }

    const tags: ITorrentTag[] = [];

    const statusTags: Record<string, { name: string; color?: string }> = {
      exclusive: { name: "Excl.", color: "deep-orange-darken-1" },
      promo25: { name: "75%", color: "lime-darken-3" },
      promo50: { name: "50%", color: "orange" },
      promo75: { name: "25%", color: "purple" },
      freeleech: { name: "Free", color: "blue" },
      rewind: { name: "Rewind" },
      refund: { name: "Refund" },
      rescue: { name: "Rescue" },
      reboot: { name: "Reboot" },
      tv_pack: { name: "完结" },
    };

    for (const key of Object.keys(statusTags)) {
      if (key in row && (row as Record<string, any>)[key] === 1) {
        tags.push(statusTags[key as keyof typeof statusTags]);
      }
    }

    if (row.limited === 1) {
      tags.push({ name: "Free", color: "blue" }, { name: "Limited UL", color: "blue-lighten-3" });
    }

    // TODO: 增加更多中文化tag，与NPHP体验一致
    const languageRegex = /(Chinese|Cantonese)(\s*\(.*\))?/i;
    const audioArray = row.audios?.split(", ").filter((item) => item.trim() !== "");
    if (audioArray?.some((audio) => languageRegex.test(audio))) {
      tags.push({ name: "中配" });
    }
    const subtitleArray = row.subtitles?.split(", ").filter((item) => item.trim() !== "");
    if (subtitleArray?.some((subtitle) => languageRegex.test(subtitle))) {
      tags.push({ name: "中字" });
    }

    tags.push({ name: "H&R", color: "red" });

    torrent.tags = tags;
    return torrent;
  }
}

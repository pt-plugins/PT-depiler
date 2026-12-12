/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/GazelleGamesAPI.cs
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/gazellegames.net/config.json
 */
import {
  ETorrentStatus,
  type IParsedTorrentListPage,
  type ISiteMetadata,
  type ISearchInput,
  type ITorrent,
  type IUserInfo,
  type ISearchEntryRequestConfig,
  type ISearchResult,
} from "../types.ts";
import { AxiosRequestConfig, AxiosResponse } from "axios";
import {
  parseValidTimeString,
  parseTimeToLiveToDate,
  extractContent,
  buildCategoryOptionsFromList,
  buildCategoryOptionsFromDict,
} from "../utils.ts";
import urlJoin from "url-join";
import Sizzle from "sizzle";
import BittorrentSite from "../schemas/AbstractBittorrentSite.ts";
import GazelleJSONAPI, {
  SchemaMetadata,
  jsonResponse,
  infoJsonResponse,
  userJsonResponse,
} from "../schemas/GazelleJSONAPI.ts";

interface groupResult {
  Artists: {
    id: number;
    name: string;
  }[];
  Year: string;
  Torrents?: Record<string, groupTorrent>;
}

interface groupTorrent {
  ID: string;
  GroupID: string;
  CategoryID: string;
  Language: string;
  Format: string;
  Encoding: string;
  Region: string;
  Remastered: string;
  RemasterYear: string;
  RemasterTitle: string;
  Scene: string;
  ReleaseTitle: string;
  GameDOXType: string;
  Size: string;
  Time: string;
  TorrentType: string;
  Miscellaneous: string;
  FreeTorrent: string;
  IsSnatched: boolean;
  Seeders: number;
  Leechers: number;
  Snatched: number;
}

interface torrentSearchResponse extends jsonResponse {
  response: Record<string, groupResult>;
}

interface ggnUserJsonResponse extends userJsonResponse {
  response: userJsonResponse["response"] & {
    stats: userJsonResponse["response"]["stats"] & {
      gold: number | null;
    };
    community: userJsonResponse["response"]["community"] & {
      hourlyGold: number | null;
      seedSize: number | null;
    };
    achievements: {
      totalPoints: number | null;
    };
  };
}

const categoryMap: Record<number, string> = {
  1: "Games",
  2: "Applications",
  3: "E-Books",
  4: "OST",
};

const GGN_PROMO_SUBTITLE_TOKEN_RE = /^(?:freeleech!?|neutral\s+leech!?|trumpable|reported)$/i;

const GGN_MONTH_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

// GGn 列表与详情页 `span.time[title]` 的标准 UTC 格式（例如 "Dec 12 2026, 04:13:15"）
const GGN_UTC_TIME_RE = /^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4}),\s*(\d{2}):(\d{2}):(\d{2})$/;

function parseGgnUrl(href: string): URL | null {
  try {
    return new URL(href, "https://gazellegames.net/");
  } catch {
    return null;
  }
}

/**
 * 精确查找行内真实种子下载链接（要求 action === "download" 且 id 为纯数字，排除 downloadall 等干扰链接）
 */
function findGgnDownloadAnchor(row: Element): { href: string; id: string } | null {
  for (const anchor of Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href*='action=download']"))) {
    const rawHref = anchor.getAttribute("href")?.trim();
    if (!rawHref) continue;
    const parsed = parseGgnUrl(rawHref);
    if (!parsed) continue;
    const action = parsed.searchParams.get("action");
    const id = parsed.searchParams.get("id");
    if (action === "download" && id && /^\d+$/.test(id)) {
      return { href: rawHref, id };
    }
  }
  return null;
}

function filterGgnTorrentRows(rows: HTMLElement[] | null): HTMLElement[] | null {
  if (!Array.isArray(rows)) return rows;
  return rows.filter((row) => findGgnDownloadAnchor(row) !== null);
}

/**
 * 提取不依赖参数顺序的种子详情链接（要求路径为 torrents.php 且 torrentid 为纯数字）
 */
function findGgnPermalinkHref(row: Element, preferPermalinkTitle = false): string {
  const anchors = Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href*='torrents.php']"));
  const hasNumericTorrentId = (anchor: HTMLAnchorElement): boolean => {
    const parsed = parseGgnUrl(anchor.getAttribute("href") ?? "");
    return Boolean(
      parsed?.pathname.endsWith("/torrents.php") && /^\d+$/.test(parsed.searchParams.get("torrentid") ?? ""),
    );
  };
  if (preferPermalinkTitle) {
    const pl = anchors.find((a) => a.getAttribute("title") === "Permalink" && hasNumericTorrentId(a));
    if (pl) return pl.getAttribute("href")!.trim();
  }
  const match = anchors.find(hasNumericTorrentId);
  return match?.getAttribute("href")?.trim() ?? "";
}

/**
 * 从 GGn 种子标题链接中一次拆分干净的标题与属性副标题（剔除 Freeleech!/Neutral Leech!/Trumpable/Reported 等已进 tags 的标签）
 */
function parseGgnTitleAndSubTitle(anchor: HTMLElement): { title: string; subTitle: string } {
  const clone = anchor.cloneNode(true) as HTMLElement;
  // 先移除已进入 tags 的促销/状态标签元素，避免与 "- Internal Link" 等同段拼接时残留 "Freeleech! -"
  clone
    .querySelectorAll("strong.freeleech_label, strong.neutralleech_label, strong.trumpable_label, .reported_label")
    .forEach((el) => el.remove());

  let rawBracketText = "";

  const infoTagsEl = clone.querySelector(".torrent_info_tags");
  if (infoTagsEl) {
    rawBracketText = infoTagsEl.textContent?.trim() ?? "";
    infoTagsEl.remove();
  }

  const fullText = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
  let title = fullText;

  if (!rawBracketText) {
    const trailingBracket = fullText.match(/\s*\[([^\]]+)\]\s*$/);
    if (trailingBracket) {
      const candidateTitle = fullText.slice(0, trailingBracket.index).trim();
      // 若剥离末尾括号会导致主标题为空（例如标题本身形如 "[Title]"），保留完整原始名称
      if (candidateTitle) {
        rawBracketText = trailingBracket[1];
        title = candidateTitle;
      }
    }
  } else {
    rawBracketText = rawBracketText.replace(/^\[/, "").replace(/\]$/, "").trim();
  }

  const subTitle = rawBracketText
    ? rawBracketText
        .split(",")
        .map((part) => part.replace(/^[\s\-–—]+|[\s\-–—]+$/g, "").trim())
        .filter((part) => part && !GGN_PROMO_SUBTITLE_TOKEN_RE.test(part))
        .join(", ")
    : "";

  return { title, subTitle };
}

/**
 * 严格按 UTC 解析 GGn 的英文月名时间戳（避免浏览器本地时区夏令时跳时或 Date.parse 宽松滚日期）
 */
function parseGgnUtcTitleTime(raw: string): number | undefined {
  const match = raw.match(GGN_UTC_TIME_RE);
  if (!match) return undefined;
  const month = GGN_MONTH_MAP[match[1].toLowerCase()];
  if (month === undefined) return undefined;
  const day = Number(match[2]);
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const ms = Date.UTC(year, month, day, hour, minute, second);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) {
    return undefined;
  }
  return ms;
}

/**
 * 解析 GGn `span.time`：优先严格按 UTC 解析 title 属性得到毫秒时间戳；
 * 缺失或非法时回落到相对时间 parseTTL，仍非法则转空串交由基类删除 time 避免整页失败。
 */
function parseGgnTimeElement(el: HTMLElement): string | number {
  const titleAttr = el.getAttribute("title")?.trim();
  if (titleAttr) {
    const utcMs = parseGgnUtcTitleTime(titleAttr);
    if (utcMs !== undefined) return utcMs;
  }

  const rawText = el.textContent?.trim() ?? "";
  if (!rawText) return "";

  const normalized = rawText.toLowerCase().includes("just now") ? "0 seconds" : rawText;
  const ttl = parseTimeToLiveToDate(normalized);
  return typeof ttl === "number" && Number.isFinite(ttl) ? ttl : "";
}

/**
 * 在同表按 GID 定位所属 tr.group 组头并读取平台/分类名
 */
function resolveGgnGroupCategory(row: HTMLElement): string {
  const gid = row.className.match(/\bgroupid_(\d+)\b/)?.[1];
  if (!gid) return "";
  const table = row.closest("table");
  const groupRow = table?.querySelector(`tr.group.group_${gid}, tr.group#group_${gid}`);
  return (
    groupRow?.querySelector("td.cats_col > div[title]")?.getAttribute("title")?.trim() ||
    groupRow?.querySelector("#groupplatform a")?.textContent?.trim() ||
    ""
  );
}

/**
 * 从 #torrent_history_table（viewseed / hitnrun / potential_hnr）的 Active（第 9 列）与 Complete（第 10 列）推算状态与进度
 */
function resolveGgnHistoryStatus(row: Element): { status: ETorrentStatus; progress: number } {
  const activeText = row.querySelector("td:nth-child(9)")?.textContent?.trim().toLowerCase();
  const completeText = row.querySelector("td:nth-child(10)")?.textContent?.trim().toLowerCase();
  if (activeText === "yes") {
    return completeText === "yes"
      ? { status: ETorrentStatus.seeding, progress: 100 }
      : { status: ETorrentStatus.downloading, progress: 0 };
  }
  if (activeText === "no") {
    return completeText === "yes"
      ? { status: ETorrentStatus.completed, progress: 100 }
      : { status: ETorrentStatus.inactive, progress: 0 };
  }
  return { status: ETorrentStatus.unknown, progress: 0 };
}

/**
 * 按当前 GGn 页面类型提取原始字符串关键词（在 transformListPage 末尾赋值，避免基类 getFieldData 将纯数字词转为 number 丢失前导零）
 */
function extractGgnKeywords(doc: Document): string {
  const parsedUrl = parseGgnUrl(doc.URL || (typeof location !== "undefined" ? location.href : ""));
  const pathname = parsedUrl?.pathname ?? "";
  const params = parsedUrl?.searchParams;

  // 1. 详情页 /torrents.php?id=...
  const detailHeading = doc.querySelector("h2#display_name");
  if (detailHeading) {
    const clone = detailHeading.cloneNode(true) as HTMLElement;
    clone.querySelector("#groupplatform")?.remove();
    clone.querySelector(".group_rating")?.remove();
    return (clone.textContent ?? "")
      .replace(/^\s*[–—-]\s*/, "")
      .replace(/\s*\(\d{4}\)\s*$/, "")
      .trim();
  }

  // 2. 用户种子页 /torrents.php?type=seeding|leeching|snatched|uploaded|downloaded|viewseed|hitnrun|potential_hnr
  if (pathname.endsWith("/torrents.php") && params?.has("type")) {
    const inputVal =
      doc.querySelector<HTMLInputElement>("table#th_search input#search_query")?.value?.trim() ||
      doc.querySelector<HTMLInputElement>("#content form input[name='search']")?.value?.trim();
    return inputVal || params.get("search")?.trim() || "";
  }

  // 3. 平台页 /artist.php 与合集页 /collections.php
  if (pathname.endsWith("/artist.php") || pathname.endsWith("/collections.php")) {
    const heading = doc.querySelector("div.header > h2")?.textContent?.trim();
    if (heading) return heading;
    return pathname.endsWith("/artist.php") ? (params?.get("artistname")?.trim() ?? "") : "";
  }

  // 4. 主种子列表页 /torrents.php（严格避开顶栏 #torrentssearch，其失焦会硬写 value="Games"）
  const browseInputs = [
    doc.querySelector<HTMLInputElement>("#torrentsbrowsesearch"),
    doc.querySelector<HTMLInputElement>("#torrentbrowse input[name='groupname']"),
    doc.querySelector<HTMLInputElement>("#torrentbrowse input[name='releasetitle']"),
  ];
  for (const input of browseInputs) {
    const val = input?.value?.trim();
    if (val) return val;
  }
  if (params) {
    for (const key of ["searchstr", "groupname", "releasetitle", "taglist"]) {
      const val = params.get(key)?.trim();
      if (val) return val;
    }
  }
  return "";
}

type TGgnListSelectors = NonNullable<ISiteMetadata["list"]>[number]["selectors"];

// GGn 各列表页面共用的基础选择器（状态使用 [id='color_*'] 属性匹配，避开页面重复 id 时 getElementById 只命中首个元素的问题）
const ggnCommonListSelectors: TGgnListSelectors = {
  id: {
    selector: ":self",
    elementProcess: (row: Element) => findGgnDownloadAnchor(row)?.id ?? "",
  },
  link: {
    selector: ":self",
    elementProcess: (row: Element) => findGgnDownloadAnchor(row)?.href ?? "",
  },
  url: {
    selector: ":self",
    elementProcess: (row: Element) => findGgnPermalinkHref(row, false),
  },
  status: {
    // GGn 用 #color_* 标记状态（需未关闭站点 disablecolors 设置），且不同页面挂在 <a> 内 <span>、<a> 本身或 <a> 外 <span>；
    // color_snatched 对应已完成，color_downloaded 未必完成故映射 inactive（不虚报 100% 进度）
    selector: "[id='color_seeding'], [id='color_leeching'], [id='color_snatched'], [id='color_downloaded']",
    text: ETorrentStatus.unknown,
    case: {
      "[id='color_seeding']": ETorrentStatus.seeding,
      "[id='color_leeching']": ETorrentStatus.downloading,
      "[id='color_snatched']": ETorrentStatus.completed,
      "[id='color_downloaded']": ETorrentStatus.inactive,
    },
  },
  progress: {
    selector: "[id='color_seeding'], [id='color_snatched']",
    text: 0,
    case: {
      "[id='color_seeding'], [id='color_snatched']": 100,
    },
  },
  tags: [
    {
      name: "Free",
      selector: "strong.freeleech_label",
      color: "blue",
    },
    {
      name: "NL.",
      selector: "strong.neutralleech_label",
      color: "deep-purple",
    },
    {
      name: "Trumpable",
      selector: "strong.trumpable_label, [id='trumpable_tag']",
      color: "amber-darken-2",
    },
    {
      name: "Reported",
      selector: ".reported_label, [id='reported_tag']",
      color: "red",
    },
  ],
};

// /torrents.php 与 /artist.php 共用的 7/8 列分组表格选择器（列 1..7 依次为 Name / When / Who / Size / Snatches / Seeders / Leechers）
// 无论个人设置开启或关闭 User Ratings 列（仅改变首列 colspan），td:nth-child(2..7) 列位始终稳定；
// 无论 Groups Open 或 Groups Closed（隐藏行仅带 .hidden），tr.group_torrent 均在 DOM 中且可完整解析。
const ggnGroupedBrowseSelectors: TGgnListSelectors = {
  ...ggnCommonListSelectors,
  // 排除 td.edition_info 版本头行、空分组及无真实下载链的 GameDOX External Link 行
  rows: {
    selector: "table#torrent_table tr.group_torrent:has(a[href*='action=download'])",
    filter: filterGgnTorrentRows,
  },
  // title 与 subTitle 统一交由 GazelleGames.parseTorrentRowForTitle 一次解析并保持 string 类型
  title: {
    selector: "td:nth-child(1) > a[href*='torrentid=']",
  },
  time: {
    selector: "td:nth-child(2) span.time",
    elementProcess: parseGgnTimeElement,
  },
  author: {
    selector: "td:nth-child(3)",
    filters: [{ name: "trim" }],
  },
  size: {
    selector: "td:nth-child(4)",
    filters: [{ name: "parseSize" }],
  },
  completed: {
    selector: "td:nth-child(5)",
    filters: [{ name: "parseNumber" }],
  },
  seeders: {
    selector: "td:nth-child(6)",
    filters: [{ name: "parseNumber" }],
  },
  leechers: {
    selector: "td:nth-child(7)",
    filters: [{ name: "parseNumber" }],
  },
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  id: "gazellegames",
  name: "GazelleGames",
  aka: ["GGn"],
  description: "GazelleGames is a Private gaming tracker",
  tags: ["游戏"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "GazelleJSONAPI",

  urls: ["uggcf://tnmryyrtnzrf.arg/"],

  category: [
    {
      name: "使用组名搜索",
      key: "use_groupname",
      notes: "可以获得更精确的搜索结果",
      options: [
        { name: "不使用", value: 0 },
        { name: "使用", value: 1 },
      ],
    },
    {
      name: "类别",
      key: "filter_cat",
      options: buildCategoryOptionsFromDict(categoryMap),
      cross: { mode: "appendQuote" },
    },
    {
      name: "评级",
      key: "rating",
      options: buildCategoryOptionsFromList(["3+", "7+", "12+", "16+", "18+", "N/A"]),
    },
    {
      name: "促销方案",
      key: "freetorrent",
      options: [
        { name: "Free", value: 1 },
        { name: "Neutral", value: 2 },
        { name: "Either", value: 3 },
        { name: "Normal", value: 4 },
      ],
    },
  ],

  search: {
    keywordPath: "params.searchstr",
    requestConfig: {
      url: "/api.php",
      params: {
        request: "search",
        search_type: "torrents",
        order_by: "time",
        order_way: "desc",
      },
    },
    advanceKeywordParams: {
      imdb: false,
    },
    requestConfigTransformer: ({ requestConfig }) => {
      if (requestConfig?.params.searchstr) {
        // remove . as not used in titles
        requestConfig.params.searchstr = requestConfig.params.searchstr.replace(/\./g, " ");
      }
      return requestConfig!;
    },
  },

  list: [
    {
      // 1. 游戏/资源组详情页：/torrents.php?id=<GID>（多版本/DLC/OST 表格，6 列，跳过 ext_link_tr 与 tr.pad.hidden）
      urlPattern: [
        "^https?://[^/?#]+/torrents\\.php\\?(?!(?:[^#]*&)?(?:action|type)=)(?:[^#]*&)?(?:id|torrentid)=\\d+(?:&[^#]*)?(?:#.*)?$",
      ],
      mergeSearchSelectors: false,
      selectors: {
        ...ggnCommonListSelectors,
        rows: {
          selector: "div.main_column table.torrent_table tr.group_torrent:has(a[href*='action=download'])",
          filter: filterGgnTorrentRows,
        },
        url: {
          selector: ":self",
          elementProcess: (row: Element) => findGgnPermalinkHref(row, true),
        },
        title: {
          // 优先命中真正的详情展开锚点，通用 href='#' 兜底排除 FL Token 按钮
          selector: [
            "td:nth-child(1) > a[onclick*='torrent_'][onclick*='toggle']",
            "td:nth-child(1) > a[href='#']:not([title='Use a FL Token'])",
          ],
        },
        category: {
          selector: ":self",
          elementProcess: (row: HTMLElement) =>
            row.ownerDocument?.querySelector("#display_name #groupplatform a")?.textContent?.trim() ?? "",
        },
        cover: {
          selector: ":self",
          elementProcess: (row: HTMLElement) =>
            row.ownerDocument?.querySelector<HTMLImageElement>("div#group_cover img")?.getAttribute("src") ?? "",
        },
        time: {
          selector: "td:nth-child(2) span.time",
          elementProcess: parseGgnTimeElement,
        },
        author: {
          selector: ":self",
          elementProcess: (row: HTMLElement) => {
            const detailsRow = row.nextElementSibling;
            if (!detailsRow?.matches("tr.pad")) return "";
            const userLink = detailsRow.querySelector("blockquote a.username");
            if (userLink?.textContent?.trim()) return userLink.textContent.trim();
            return /Uploaded by\s+Anonymous/i.test(detailsRow.querySelector("blockquote")?.textContent ?? "")
              ? "Anonymous"
              : "";
          },
        },
        size: {
          selector: "td:nth-child(3)",
          filters: [{ name: "parseSize" }],
        },
        completed: {
          selector: "td:nth-child(4)",
          filters: [{ name: "parseNumber" }],
        },
        seeders: {
          selector: "td:nth-child(5)",
          filters: [{ name: "parseNumber" }],
        },
        leechers: {
          selector: "td:nth-child(6)",
          filters: [{ name: "parseNumber" }],
        },
      },
    },
    {
      // 2. A 类 7 列用户种子页：/torrents.php?type=seeding|leeching|snatched|uploaded|downloaded（排除 action/id/torrentid 与 #1 严格互斥）
      urlPattern: [
        "^https?://[^/?#]+/torrents\\.php\\?(?!(?:[^#]*&)?(?:action|id|torrentid)=)(?:[^#]*&)?type=(?:seeding|leeching|snatched|uploaded|downloaded)(?:&[^#]*)?(?:#.*)?$",
      ],
      mergeSearchSelectors: false,
      selectors: {
        ...ggnCommonListSelectors,
        rows: {
          selector: [
            "table#seeding_table tr[id^='torrent']:has(a[href*='action=download'])",
            "table#leeching_table tr[id^='torrent']:has(a[href*='action=download'])",
            "table#snatched_table tr[id^='torrent']:has(a[href*='action=download'])",
            "table#uploaded_table tr[id^='torrent']:has(a[href*='action=download'])",
            "table#downloaded_table tr[id^='torrent']:has(a[href*='action=download'])",
          ].join(", "),
          filter: filterGgnTorrentRows,
        },
        category: {
          selector: "td.cats_col > div[title]",
          attr: "title",
        },
        title: {
          selector: "td:nth-child(2) a[href*='torrentid=']",
        },
        time: {
          selector: "td:nth-child(3) span.time",
          elementProcess: parseGgnTimeElement,
        },
        size: {
          selector: "td:nth-child(4)",
          filters: [{ name: "parseSize" }],
        },
        completed: {
          selector: "td:nth-child(5)",
          filters: [{ name: "parseNumber" }],
        },
        seeders: {
          selector: "td:nth-child(6)",
          filters: [{ name: "parseNumber" }],
        },
        leechers: {
          selector: "td:nth-child(7)",
          filters: [{ name: "parseNumber" }],
        },
      },
    },
    {
      // 3. B 类历史记录表：/torrents.php?type=viewseed|hitnrun|potential_hnr（#torrent_history_table，11/12 列，无 S/L/C 与 #color_*，用 Active/Complete 推算状态）
      urlPattern: [
        "^https?://[^/?#]+/torrents\\.php\\?(?!(?:[^#]*&)?(?:action|id|torrentid)=)(?:[^#]*&)?type=(?:viewseed|hitnrun|potential_hnr)(?:&[^#]*)?(?:#.*)?$",
      ],
      mergeSearchSelectors: false,
      selectors: {
        ...ggnCommonListSelectors,
        rows: {
          selector: "table#torrent_history_table tr:has(a[href*='action=download'])",
          filter: filterGgnTorrentRows,
        },
        category: {
          selector: "td.cats_col > div[title]",
          attr: "title",
        },
        title: {
          selector: "td:nth-child(2) a[href*='torrentid=']",
        },
        size: {
          selector: "td:nth-child(4)",
          filters: [{ name: "parseSize" }],
        },
        status: {
          selector: ":self",
          elementProcess: (row: Element) => resolveGgnHistoryStatus(row).status,
        },
        progress: {
          selector: ":self",
          elementProcess: (row: Element) => resolveGgnHistoryStatus(row).progress,
        },
      },
    },
    {
      // 4. 主种子列表页：/torrents.php（含 basic / advanced 搜索与筛选，避开 id/torrentid/type 及非列表 action）
      urlPattern: [
        "^https?://[^/?#]+/torrents\\.php(?:\\?(?!(?:[^#]*&)?(?:id|torrentid|type)=)(?!(?:[^#]*&)?action=(?!(?:basic|advanced)(?:[&#]|$)))[^#]*)?(?:#.*)?$",
      ],
      mergeSearchSelectors: false,
      selectors: {
        ...ggnGroupedBrowseSelectors,
        category: {
          selector: ":self",
          elementProcess: resolveGgnGroupCategory,
        },
      },
    },
    {
      // 5. 平台页：/artist.php?id=<PID> 或 ?artistname=<Platform>（与 /torrents.php 前 7 列一致）
      urlPattern: [
        "^https?://[^/?#]+/artist\\.php\\?(?!(?:[^#]*&)?action=)(?:[^#]*&)?(?:id=\\d+|artistname=[^&#]+)(?:&[^#]*)?(?:#.*)?$",
      ],
      mergeSearchSelectors: false,
      selectors: {
        ...ggnGroupedBrowseSelectors,
        category: {
          selector: ":self",
          elementProcess: (row: HTMLElement) =>
            row.ownerDocument?.querySelector("div.header > h2")?.textContent?.trim() ?? "",
        },
      },
    },
    {
      // 6. 合集页（Bundles）：/collections.php?id=<CID>（5 列，不含 When 与 Who）
      urlPattern: [
        "^https?://[^/?#]+/collections\\.php\\?(?!(?:[^#]*&)?action=)(?:[^#]*&)?id=\\d+(?:&[^#]*)?(?:#.*)?$",
      ],
      mergeSearchSelectors: false,
      selectors: {
        ...ggnCommonListSelectors,
        rows: {
          selector: "table#torrent_table tr.group_torrent:has(a[href*='action=download'])",
          filter: filterGgnTorrentRows,
        },
        title: {
          selector: "td:nth-child(1) > a[href*='torrentid=']",
        },
        category: {
          selector: ":self",
          elementProcess: resolveGgnGroupCategory,
        },
        size: {
          selector: "td:nth-child(2)",
          filters: [{ name: "parseSize" }],
        },
        completed: {
          selector: "td:nth-child(3)",
          filters: [{ name: "parseNumber" }],
        },
        seeders: {
          selector: "td:nth-child(4)",
          filters: [{ name: "parseNumber" }],
        },
        leechers: {
          selector: "td:nth-child(5)",
          filters: [{ name: "parseNumber" }],
        },
      },
    },
  ],

  userInfo: {
    ...SchemaMetadata.userInfo,
    selectors: {
      ...SchemaMetadata.userInfo.selectors!,
      bonus: { selector: "response.stats.gold" },
      bonusPerHour: { selector: "response.community.hourlyGold" },
      seedingSize: { selector: "response.community.seedSize" },
      // 并不是做种积分，只是用于表示升级所需积分
      seedingBonus: { selector: "response.achievements.totalPoints" },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Amateur",
    },
    {
      id: 2,
      name: "Gamer",
      seedingBonus: 600,
      privilege: "Can send invites",
    },
    {
      id: 3,
      name: "Pro Gamer",
      seedingBonus: 1200,
      isKept: true,
      privilege: "Access to the Pro Gamers forum and Invites forum; Immunity from inactivity pruning",
    },
    {
      id: 4,
      name: "Elite Gamer",
      seedingBonus: 2100,
      isKept: true,
      privilege: "Edit any torrent; Immunity from Hit 'n' Runs",
    },
    {
      id: 5,
      name: "Legendary Gamer",
      seedingBonus: 3000,
      isKept: true,
      privilege: "Access to the Legendary Gamer Invites forum",
    },
    {
      id: 6,
      name: "Master Gamer",
      seedingBonus: 4200,
      isKept: true,
    },
    {
      id: 7,
      name: "Gaming God",
      seedingBonus: 6000,
      isKept: true,
      privilege: "Can send unlimited Invites",
    },
  ],

  userInputSettingMeta: [
    {
      name: "token",
      label: "Token",
      hint: "请在用户设置中生成 API key，指定权限 User 和 Torrents",
      required: true,
    },
  ],
};

export default class GazelleGames extends GazelleJSONAPI {
  public override async getSearchResult(
    keywords?: string,
    searchEntry: ISearchEntryRequestConfig = {},
  ): Promise<ISearchResult> {
    const params = searchEntry?.requestConfig?.params;

    if (params && "use_groupname" in params) {
      if (params.use_groupname) {
        searchEntry.keywordPath = "params.groupname";
      }
      delete params.use_groupname;
    }

    return super.getSearchResult(keywords, searchEntry);
  }

  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    // 设置默认的 responseType，这样其他配置不需要显式声明
    axiosConfig.responseType = "json";

    // 在请求的 headers 中添加 存取令牌
    axiosConfig.headers = {
      ...axiosConfig.headers,
      "X-API-Key": this.userConfig.inputSetting!.token ?? "",
    };

    return super.request<T>(axiosConfig, checkLogin);
  }

  protected override async requestApi<T extends jsonResponse>(
    action: string,
    params: { [key: string]: any },
  ): Promise<AxiosResponse<T>> {
    return await this.request<T>({
      url: "/api.php",
      params: { request: action, ...params },
    });
  }

  protected override async requestApiInfo(): Promise<infoJsonResponse> {
    const { data: apiInfo } = await this.requestApi<infoJsonResponse>("quick_user", {});
    return apiInfo;
  }

  private transformGGnTorrents(authkey: string, passkey: string, rows: groupResult[]): ITorrent[] {
    const results: ITorrent[] = [];
    for (const group of rows) {
      if (!group.Torrents) continue;
      for (const torrent of Object.values(group.Torrents)) {
        const tags: { name: string; color: string }[] = [];

        switch (torrent.FreeTorrent) {
          case "1": {
            tags.push({ name: "Free", color: "blue" });
            break;
          }
          case "2": {
            tags.push({ name: "Neutral", color: "cyan" });
            break;
          }
        }

        const torrentProps: string[] = [];
        const relYear =
          torrent.Miscellaneous === "GameDOX"
            ? ""
            : (torrent.RemasterYear !== "0" && torrent.RemasterYear) ||
              (group.Year !== "0" && group.Year) ||
              (torrent.Remastered === "1" && "Unknown Release(s)") ||
              "";

        const torEdition = torrent.Miscellaneous === "GameDOX" ? torrent.GameDOXType : torrent.RemasterTitle;

        [
          relYear,
          torEdition,
          torrent.Language,
          torrent.Region,
          torrent.Format,
          torrent.Encoding,
          torrent.Miscellaneous,
        ].forEach((prop) => {
          if (prop) torrentProps.push(prop);
        });

        if (parseInt(torrent.Scene)) {
          torrentProps.push("Scene");
        }

        // GGn 每一个平台对应一个 Artist，每一个种子一般只有一个平台
        const platform = group.Artists.length > 0 ? group.Artists[0].name : "";

        results.push({
          site: this.metadata.id, // 补全种子的 site 属性
          id: parseInt(torrent.ID),
          title: extractContent(torrent.ReleaseTitle),
          subTitle: torrentProps.join(" / "),
          seeders: torrent.Seeders,
          leechers: torrent.Leechers,
          completed: torrent.Snatched,
          category: platform ? platform : categoryMap[parseInt(torrent.CategoryID)],
          size: parseInt(torrent.Size),
          time: parseValidTimeString(torrent.Time) as number,
          url: urlJoin(this.url, `torrents.php?id=${torrent.GroupID}&torrentid=${torrent.ID}`),
          link: urlJoin(
            this.url,
            `torrents.php?action=download&id=${torrent.ID}&authkey=${authkey}&torrent_pass=${passkey}`,
          ),
          tags,
        });
      }
    }
    return results;
  }

  /**
   * 一次解析标题锚点并直接写入字符串 title / subTitle，避免重复克隆以及基类 getFieldData
   * 将纯数字游戏名（如 "2048"、"0012"、"0"）转成 number 导致前端 middle 省略模式抛 text.slice 异常
   */
  protected parseTorrentRowForTitle(
    torrent: Partial<ITorrent>,
    row: Element | object,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    if (!(row instanceof Element)) {
      return torrent;
    }

    const rawSelectors = searchConfig.searchEntry?.selectors?.title?.selector;
    const selectorList = Array.isArray(rawSelectors) ? rawSelectors : rawSelectors ? [rawSelectors] : [];

    let anchor: HTMLElement | null = null;
    for (const sel of selectorList) {
      const matched = Sizzle(sel, row);
      if (matched.length > 0) {
        anchor = matched[0] as HTMLElement;
        break;
      }
    }

    if (anchor) {
      const { title, subTitle } = parseGgnTitleAndSubTitle(anchor);
      torrent.title = title;
      torrent.subTitle = subTitle;
    } else {
      torrent.title = "";
      torrent.subTitle = "";
    }

    return torrent;
  }

  public override async transformListPage(doc: Document): Promise<IParsedTorrentListPage> {
    const retData = await super.transformListPage(doc);
    // 在最后以原始字符串回填 keywords，避免基类 getFieldData 把纯数字搜索词转为 number（丢失前导零或 "0" 变 falsy）
    retData.keywords = extractGgnKeywords(doc);
    return retData;
  }

  public override async transformSearchPage(
    doc: torrentSearchResponse | Document,
    searchConfig: ISearchInput,
  ): Promise<ITorrent[]> {
    if (doc instanceof Document) {
      // 父类 GazelleJSONAPI.transformSearchPage 仅解析 JSON 信封，列表页 DOM 需委托回 AbstractBittorrentSite 通用行解析
      return BittorrentSite.prototype.transformSearchPage.call(this, doc, searchConfig);
    }

    if (doc.status === "success") {
      const { authkey, passkey } = await this.getAuthKey();
      const rows = Object.values(doc.response);
      const torrents = this.transformGGnTorrents(authkey, passkey, rows);
      return torrents;
    }
    return [];
  }

  protected override async getUserExtendInfo(userId: number): Promise<Partial<IUserInfo>> {
    await this.sleepAction(this.metadata.userInfo?.requestDelay);

    const { data: apiUser } = await this.requestApi<ggnUserJsonResponse>("user", {
      id: userId,
    });

    return this.getFieldsData(apiUser, this.metadata.userInfo!.selectors!, [
      "joinTime",
      "seeding",
      "uploads",
      "invited",
      "bonus",
      "bonusPerHour",
      "seedingSize",
      "seedingBonus",
      "lastAccessAt",
    ] as (keyof Partial<IUserInfo>)[]) as Partial<IUserInfo>;
  }
}

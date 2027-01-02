import Sizzle from "sizzle";
import { mergeWith, toMerged } from "es-toolkit";
import { set } from "es-toolkit/compat";

import PrivateSite from "./AbstractPrivateSite";
import {
  type TSchemaMetadata,
  EResultParseStatus,
  ETorrentStatus,
  type IElementQuery,
  type IExpandableTorrentListSection,
  type ILevelRequirement,
  type IParsedTorrentListPage,
  type IParsedTorrentListSection,
  type ISearchCategories,
  type ISearchInput,
  type ITorrent,
  type ITorrentTag,
  type IUserInfo,
  type TSchemaMetadataListSelectors,
} from "../types";
import {
  createDocument,
  definedFilters,
  extractContent,
  parseSizeString,
  parseTimeToLiveToDate,
  parseTimeWithZone,
  parseValidTimeString,
  sizePattern,
} from "../utils";

export const CategoryIncldead: ISearchCategories = {
  name: "显示断种/活种？",
  key: "incldead",
  options: [
    { name: "全部", value: 0 },
    { name: "仅活种", value: 1 },
    { name: "仅断种", value: 2 },
  ],
  cross: false,
};

export const CategorySpstate: ISearchCategories = {
  name: "促销种子？",
  key: "spstate",
  options: [
    { name: "全部", value: 0 },
    { name: "普通", value: 1 },
    { name: "免费", value: 2 },
    { name: "2X", value: 3 },
    { name: "2X免费", value: 4 },
    { name: "50%", value: 5 },
    { name: "2X 50%", value: 6 },
    { name: "30%", value: 7 },
  ],
  cross: false,
};

export const CategoryInclbookmarked: ISearchCategories = {
  name: "显示收藏？",
  key: "inclbookmarked",
  options: [
    { name: "全部", value: 0 },
    { name: "仅收藏", value: 1 },
    { name: "仅未收藏", value: 2 },
  ],
  cross: false,
};

export const baseUserIdSelector: string[] = [
  /**
   * 优先使用 #info_block 中的链接，因为部分站点可能会在其他位置放置一个指向其他用户详情页的链接，导致获取到其他用户的 id 和 name
   * refs: https://github.com/xiaomlove/nexusphp/blob/3dae3aec8d8340d48f9bf544479aa4dac4456cb6/include/functions.php#L2706-L2710
   */
  "#info_block a[href*='userdetails.php'][href*='id=']:first",
  // 原PTPP使用的选择器
  "a[href*='userdetails.php'][class*='Name']:first",
  "a[href*='userdetails.php']:first",
];

export const baseTitleQuery: IElementQuery = {
  selector: [
    "a[href^='details.php?id='][title]:has(b)",
    "a[href*='details.php?id='][href*='hit']",
    "a[href*='hit'][title]",
    "a[href*='hit']:has(b)",
  ],
};

export const baseLinkQuery: IElementQuery = {
  selector: ['a[href*="download.php?id="]:has(> img[alt="download"])'],
  attr: "href",
} as const;

export function createUserBonusSelectorFn(bonusKeys: string[]): IElementQuery {
  const bonusRegExp = new RegExp(`(${bonusKeys.join("|")}).+?([\\d.]+)`);
  return {
    selector: [
      ...bonusKeys.map(
        (bonusKey) =>
          "td.rowhead" +
          // 防止 &nbsp; 影响
          bonusKey
            .split(" ")
            .map((x) => `:contains('${x}')`)
            .join("") +
          ` + td`,
      ),
      ...bonusKeys.map((bonusKey) => `td.rowfollow:contains('${bonusKey}')`),
    ],
    filters: [
      (query: string) => {
        query = query.replace(/,/g, "");
        if (bonusRegExp.test(query)) {
          query = query.match(bonusRegExp)![2];
          return parseFloat(query);
        } else if (/[\d.]+/.test(query)) {
          return parseFloat(query.match(/[\d.]+/)![0]);
        }
        return query;
      },
    ],
  };
}

/**
 * NexusPHP 的下载状态进度条（如 `<div title="seeding 100%">`）在部分站点中并非标题所在单元格内的第一个 div
 * （例如 Depth Studio 将标题说明的 div 置于进度条之前），此时直接取第一个 div 会因该 div 无 title 而解析失败。
 * refs: https://github.com/xiaomlove/nexusphp/blob/php8/nexus/Torrent/Torrent.php renderProgressBar()
 */
const progressElementSelector = ["leeching", "seeding", "inactivity"]
  .map((status) => `div[title^='${status}']`)
  .join(", ");

const parseProgressElement = (element: HTMLElement) => {
  const candidates: (HTMLElement | null | undefined)[] = [];
  const parentElement = element.parentElement;
  if (parentElement) {
    // 优先匹配同一行内、带下载状态 title 的进度条
    candidates.push(...(Sizzle(`${progressElementSelector}:first`, parentElement) as HTMLElement[]));
    // 兜底：仍按 NPHP 默认输出，取标题所在单元格内的第一个 div
    candidates.push(parentElement.querySelector("div"));
  }

  for (const progressElement of candidates) {
    const parts = progressElement?.getAttribute("title")?.split(" ");
    if (parts?.length !== 2) continue;
    return { status: parts[0], progress: parts[1] };
  }

  return null;
};

/**
 * 处理 NexusPHP 中 DiffInSection 的 HnR，例如 [xx区: 0/0/10 yy区: 0/0/10 ...]
 * refs: https://github.com/xiaomlove/nexusphp/blob/php8/app/Repositories/HitAndRunRepository.php#L445
 * @param element HTMLElement，由选择器匹配到，选择器通常是 "#info_block a[href*='myhr.php']:last"
 */
export const parseSectionedHitAndRunElement = (element: HTMLElement) => {
  const textContent = element.textContent || "";
  const preWarningCount = [...textContent.matchAll(/\s(\d+)\//g)]
    .map((m) => parseInt(m[1] || "0", 10)) // m[1] 是捕获组
    .filter(Number.isFinite)
    .reduce((acc, val) => acc + val, 0);

  const fontElements = element.querySelectorAll("font[color*='red']") ?? [];
  const unsatisfiedCount = Array.from(fontElements)
    .map((e) => parseInt(e.textContent?.trim() || "0", 10))
    .filter(Number.isFinite)
    .reduce((acc, val) => acc + val, 0);

  return { hnrPreWarning: preWarningCount || 0, hnrUnsatisfied: unsatisfiedCount || 0 };
};

/**
 * Create an element processor to extract a cleaned subtitle string from a torrent title element.
 *
 * This factory returns a function which, given an HTMLElement that belongs to a title row,
 * will inspect its parent's innerHTML, split on "<br>", and take the last fragment as the
 * subtitle HTML. It then removes any nodes matching `removeSelectors` from that fragment
 * before returning the cleaned text content. If no subtitle fragment is found, it returns
 * an empty string.
 *
 * @param removeSelectors - Array of CSS selectors to remove from the subtitle fragment. Defaults to [].
 *                          Each selector will be used with querySelectorAll on a temporary container.
 * @param self - When true (default) remove the matched element itself; when false remove its parent element instead.
 * @returns A function that accepts the matched title element and returns the cleaned subtitle string.
 */
export const subTitleRemoveExtraElement =
  (removeSelectors: string[] = [], self: boolean = true) =>
  (element: HTMLElement) => {
    const testSubTitle = element.parentElement!.innerHTML.split("<br>");
    if (testSubTitle && testSubTitle.length > 1) {
      const subTitleHtml = testSubTitle[testSubTitle.length - 1];

      // 移除 removeSelectors 的内容
      const div = document.createElement("div");
      div.innerHTML = subTitleHtml;
      for (const removeSelectorsKey of removeSelectors) {
        div.querySelectorAll(removeSelectorsKey).forEach((el) => (self ? el : el.parentElement!).remove());
      }
      return extractContent(div.innerHTML).trim();
    }
    return "";
  };

/**
 * From:
 * - https://github.com/xiaomlove/nexusphp/blob/ee30a70cb9e81628ca6721883aaddab58f789891/app/Models/User.php#L61-L68
 * - https://github.com/xiaomlove/nexusphp/blob/ee30a70cb9e81628ca6721883aaddab58f789891/config/allconfig.php#L20-L51
 */
export const xiaomloveDefaultUserLevelRequirements = [
  {
    id: 1,
    name: "Peasant",
    privilege:
      "被降级的用户，他们有30天时间来提升分享率，否则他们会被踢。不能发表趣味盒内容;不能申请友情链接;不能上传字幕。",
  },
  {
    id: 2,
    name: "User",
    privilege: "新用户的默认级别。只能在每周六中午12点至每周日晚上11点59分发布种子。",
  },
  {
    id: 3,
    name: "Power User",
    interval: "P4W",
    seedingBonus: 40000,
    downloaded: "50GB",
    ratio: 1.05,
    privilege:
      "得到一个邀请名额;可以直接发布种子;可以查看NFO文档;可以查看用户列表;可以请求续种;可以发送邀请;" +
      "可以查看排行榜;可以查看其它用户的种子历史(如果用户隐私等级未设置为”强”);可以删除自己上传的字幕。",
  },
  {
    id: 4,
    name: "Elite User",
    interval: "P8W",
    seedingBonus: 80000,
    downloaded: "120GB",
    ratio: 1.55,
    privilege: "Elite User及以上用户封存账号后不会被删除。",
  },
  {
    id: 5,
    name: "Crazy User",
    interval: "P15W",
    seedingBonus: 150000,
    downloaded: "300GB",
    ratio: 2.05,
    privilege: "得到两个邀请名额;可以在做种/下载/发布的时候选择匿名模式。",
  },
  {
    id: 6,
    name: "Insane User",
    interval: "P25W",
    seedingBonus: 250000,
    downloaded: "500GB",
    ratio: 2.55,
    privilege: "可以查看普通日志。",
  },
  {
    id: 7,
    name: "Veteran User",
    interval: "P40W",
    seedingBonus: 400000,
    downloaded: "750GB",
    ratio: 3.05,
    isKept: true,
    privilege: "得到三个邀请名额；可以查看其它用户的评论、帖子历史。Veteran User及以上用户会永远保留账号。",
  },
  {
    id: 8,
    name: "Extreme User",
    interval: "P60W",
    seedingBonus: 600000,
    downloaded: "1024GB",
    ratio: 3.55,
    isKept: true,
    privilege: "可以更新过期的外部信息；可以查看Extreme User论坛。",
  },
  {
    id: 9,
    name: "Ultimate User",
    interval: "P80W",
    seedingBonus: 800000,
    downloaded: "1536GB",
    ratio: 4.05,
    isKept: true,
    privilege: "得到五个邀请名额。",
  },
  {
    id: 10,
    name: "Nexus Master",
    interval: "P100W",
    seedingBonus: 1000000,
    downloaded: "3072GB",
    ratio: 4.55,
    isKept: true,
    privilege: "得到十个邀请名额。",
  },
  {
    id: 100,
    groupType: "vip",
    name: "VIP",
    nameAka: ["贵宾", "贵宾(VIP)"],
    privilege: "和Nexus Master拥有相同权限并被认为是精英成员。免除自动降级。",
  },
  {
    id: 200,
    groupType: "manager",
    name: "Retiree",
    nameAka: ["养老族", "养老族(Retiree)"],
    privilege: "退休后的管理组成员。",
  },
  {
    id: 201,
    groupType: "manager",
    name: "Uploader",
    nameAka: ["发布员", "发布员(Uploader)"],
    privilege: "专注的发布者。免除自动降级；可以查看匿名用户的真实身份。",
  },
  {
    id: 202,
    groupType: "manager",
    name: "Moderator",
    nameAka: ["总版主", "总版主(Moderator)"],
    privilege:
      "可以查看管理组信箱、举报信箱；管理趣味盒内容、投票内容；可以编辑或删除任何发布的种子；可以管理候选；可以管理论坛帖子、用户评论；" +
      "可以查看机密日志；可以删除任何字幕；可以管理日志中的代码、史册；可以查看用户的邀请记录；可以管理用户帐号的一般信息。" +
      "不能管理友情链接、最近消息、论坛版块；不能将种子设为置顶或促销；不能查看用户IP或Email等机密信息；不能删除账号。",
  },
  {
    id: 203,
    groupType: "manager",
    name: "Administrator",
    nameAka: ["管理员", "管理员(Administrator)"],
    privilege: "除了不能改变站点设定、管理捐赠外，可以做任何事。",
  },
  {
    id: 204,
    groupType: "manager",
    name: "Sysop",
    nameAka: ["维护开发员", "维护开发员(Sysop)"],
    privilege: "网站开发/维护人员，可以改变站点设定，不能管理捐赠。",
  },
  {
    id: 205,
    groupType: "manager",
    name: "Staff Leader",
    nameAka: ["主管", "主管(Staff Leader)"],
    privilege: "网站主管，可以做任何事。",
  },
] as const satisfies readonly ILevelRequirement[];

/** 默认等级表里已定义的等级名，作为 `createUserLevelRequirements` 的字典键 */
export type TDefaultUserLevelName = (typeof xiaomloveDefaultUserLevelRequirements)[number]["name"];

/**
 * `createUserLevelRequirements` 的字典值：
 * - `string`：直接作为新的 `name`；
 * - `string[]`：`[0]` 作为新的 `name`，其余作为别名；
 * - `object`：按字段追加覆盖默认等级（`id`、`name` 不允许覆盖）。
 */
export type TDefaultUserLevelRequirementOverride = string | string[] | Omit<ILevelRequirement, "id" | "name">;

/**
 * 部分 NexusPHP 站点只改了等级名称、没有改升降级阈值，可用该助手函数在
 * `xiaomloveDefaultUserLevelRequirements` 的基础上批量改名，而不必整张表抄一遍。
 *
 * - `string`：写入 `name`，原等级名保留到 `nameAka`；
 * - `string[]`：`[0]` 写入 `name`，原等级名与数组里声明的所有名字（含 `[0]`）一并写入
 *   `nameAka`（去重后），保证新旧称呼都能匹配 `levelId`；
 * - `object`：以追加覆盖的形式合并（`{ ...默认等级, ...object }`）。
 *
 * @example
 * ```ts
 * levelRequirements: createUserLevelRequirements({
 *   Peasant: "蜂卵",
 *   User: ["工蜂", "Worker Bee"],
 *   "Power User": { privilege: "本站的 Power User 特权说明" },
 * }),
 * ```
 */
export function createUserLevelRequirements(
  overrideByName: Partial<Record<TDefaultUserLevelName, TDefaultUserLevelRequirementOverride>> = {},
): ILevelRequirement[] {
  return xiaomloveDefaultUserLevelRequirements.map((level): ILevelRequirement => {
    const override = overrideByName[level.name];
    if (override === undefined) {
      return { ...level };
    }

    if (typeof override === "string") {
      return { ...level, name: override, nameAka: [level.name] };
    }

    if (Array.isArray(override)) {
      if (override.length === 0) {
        return { ...level };
      }
      // 原等级名 + 数组声明的所有名字（含 [0]）都能匹配 levelId，重复的只保留一个
      return { ...level, name: override[0], nameAka: [...new Set([level.name, ...override])] };
    }

    return { ...level, ...override };
  });
}

/**
 * `xiaomloveDefaultUserLevelRequirements` 去掉「做种积分（seed_points）」门槛后的版本。
 *
 * xiaomlove 的升级判定见 `include/cleanup.php` 的 `promotion()`：
 *   `class = 上一级 AND downloaded >= X AND seed_points >= getMinSeedPoints(等级) AND uploaded/downloaded >= R AND added < …`
 * 其中 `seed_points` 门槛默认是 40000/80000/150000/… （`app/Models/User.php` 的 `User::$classes` 的 `min_seed_points`），
 * 站点可以在「站点设定 → 账号设定」里把各级 `{class}_min_seed_points` 改成 0 来取消该条件（此时 FAQ 里通常只剩
 * 注册周数 + 下载量 + 分享率，`getMinSeedPoints()` 返回 0，SQL 恒真）。
 *
 * - 站点把各级 `{class}_min_seed_points` 置 0（升级只看注册时长 / 下载量 / 分享率）时用这份表；
 * - 需要完整还原 xiaomlove 默认（含 seed_points 门槛）的站点，直接用 `xiaomloveDefaultUserLevelRequirements`。
 */
export const defaultUserLevelRequirements: ILevelRequirement[] = xiaomloveDefaultUserLevelRequirements.map(
  (rawLevel) => {
    // `xiaomloveDefaultUserLevelRequirements` 是 `as const` 的联合字面量类型，Peasant/User 两级没有 seedingBonus
    // 字段，不能直接解构；先收敛回 ILevelRequirement 再剥离。下划线前缀表示该字段是刻意丢弃的。
    const { seedingBonus: _dropped, ...level } = rawLevel as ILevelRequirement;
    return level;
  },
);

/**
 * NexusPHP 模板默认配置，对于大多数NPHP站点都通用
 * @protected
 */
/** 本引擎一定会提供的键；列出来之后消费方读它们不必再写非空断言 */
type TMetadataKeys = "version" | "schema" | "type" | "timezoneOffset" | "search" | "list" | "detail" | "userInfo";

export type TNexusUserTorrentSectionType = "uploaded" | "seeding" | "leeching" | "completed" | "incomplete";

export const userDetailsListMetadata = {
  urlPattern: ["/userdetails\\.php"],
};

const NEXUS_USER_TORRENT_SECTION_DEFAULTS: ReadonlyArray<{
  type: TNexusUserTorrentSectionType;
  containerId: string;
  fallbackLabel: string;
}> = [
  { type: "uploaded", containerId: "ka", fallbackLabel: "发布种子" },
  { type: "seeding", containerId: "ka1", fallbackLabel: "当前做种" },
  { type: "leeching", containerId: "ka2", fallbackLabel: "当前下载" },
  { type: "completed", containerId: "ka3", fallbackLabel: "完成种子" },
  { type: "incomplete", containerId: "ka4", fallbackLabel: "未完成种子" },
];

const NEXUS_USER_TORRENT_SECTION_TYPE_SET = new Set<string>(
  NEXUS_USER_TORRENT_SECTION_DEFAULTS.map((item) => item.type),
);

const NEXUS_USER_TORRENT_SECTION_ORDER: Record<TNexusUserTorrentSectionType, number> = {
  uploaded: 0,
  seeding: 1,
  leeching: 2,
  completed: 3,
  incomplete: 4,
};

const TORRENT_STATUS_PRIORITY: Record<ETorrentStatus, number> = {
  [ETorrentStatus.seeding]: 4,
  [ETorrentStatus.downloading]: 3,
  [ETorrentStatus.completed]: 2,
  [ETorrentStatus.inactive]: 1,
  [ETorrentStatus.unknown]: 0,
};

const USER_TORRENT_AJAX_CALL_REGEX =
  /getusertorrentlistajax\s*\(\s*['"]?\d+['"]?\s*,\s*['"](uploaded|seeding|leeching|completed|incomplete)['"]\s*,\s*['"]([^'"]+)['"]/i;

const isHiddenElement = (element: HTMLElement | null): boolean => {
  if (!element) return true;
  if (element.hidden) return true;
  if (element.style?.display?.trim().toLowerCase() === "none") return true;
  const styleAttr = element.getAttribute("style") || "";
  if (/(?:^|;)\s*display\s*:\s*none\b/i.test(styleAttr)) return true;
  if (element.isConnected && typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    if (window.getComputedStyle(element).display === "none") return true;
  }
  return false;
};

export const SchemaMetadata: TSchemaMetadata<TMetadataKeys> = {
  version: 0,
  schema: "NexusPHP",
  type: "private",
  timezoneOffset: "+0800", // NPHP 一般都是国内用，时区多为 +0800
  search: {
    keywordPath: "params.search",
    requestConfig: {
      url: "/torrents.php",
      params: { notnewword: 1 },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          set(config!, "params.search_area", 4); // params "&search_area=4"
          return config!;
        },
      },
    },
    selectors: {
      // row 等信息由 transformSearchPage 根据搜索结果自动生成
      link: baseLinkQuery, // 种子下载链接
      url: {
        ...baseLinkQuery,
        filters: [
          { name: "querystring", args: ["id"] },
          { name: "prepend", args: ["/details.php?id="] },
        ],
      }, // 种子页面链接
      id: {
        ...baseLinkQuery,
        filters: [{ name: "querystring", args: ["id"] }],
      },
      title: {
        ...baseTitleQuery,
        text: "",
        elementProcess: (element) => {
          return (element.getAttribute("title") || element.textContent || "").trim();
        },
      },
      subTitle: {
        ...baseTitleQuery,
        text: "",
        elementProcess: subTitleRemoveExtraElement(["a, span, img"], true),
      },
      // Only present when the site enables "display cover on torrent list" for this search box
      cover: { selector: "table.torrentname img.nexus-lazy-load", data: "src" },
      progress: {
        ...baseTitleQuery,
        elementProcess: (element) => {
          const parsedProgress = parseProgressElement(element);
          if (!parsedProgress) return "0";
          return parseFloat(parsedProgress.progress);
        },
      },
      status: {
        ...baseTitleQuery,
        text: ETorrentStatus.unknown,
        elementProcess: (element) => {
          const parsedProgress = parseProgressElement(element);
          if (!parsedProgress) return ETorrentStatus.unknown;
          switch (parsedProgress.status) {
            case "leeching":
              return ETorrentStatus.downloading;
            case "seeding":
              return ETorrentStatus.seeding;
            case "inactivity":
              return parsedProgress.progress == "100%" ? ETorrentStatus.completed : ETorrentStatus.inactive;
          }
          return ETorrentStatus.unknown;
        },
      },
      category: {
        text: "Other",
        selector: ["a:first"],
        elementProcess: (element: HTMLElement) => {
          let category = "Other";
          const categoryImgAnother = element.querySelector("img:nth-child(1)"); // img:first
          if (categoryImgAnother) {
            category = categoryImgAnother.getAttribute("title") || categoryImgAnother.getAttribute("alt") || category;
          } else {
            return element.textContent || category;
          }

          return category.trim();
        },
      },
      time: {
        text: 0,
        elementProcess: (element: HTMLElement) => {
          let time: number | string = 0;
          try {
            const AccurateTimeAnother = element.querySelector("span[title], time[title]");
            if (AccurateTimeAnother) {
              time = AccurateTimeAnother.getAttribute("title")!;
            } else {
              time = extractContent(element.innerHTML.replace("<br>", " "));
            }

            if (time.match(/\d+[分时天月年]/g)) {
              time = parseTimeToLiveToDate(time);
            } else {
              time = parseValidTimeString(time);
            }
          } catch {}
          return time as number;
        },
      },
      ext_douban: {
        selector: ["span[data-doubanid]", "a[href*='douban.com']"],
        elementProcess: (element: HTMLAnchorElement | HTMLSpanElement) => {
          if (element.tagName.toLowerCase() === "span") {
            return element.dataset.doubanid || "";
          } else if (element.tagName.toLowerCase() === "a") {
            return (element as HTMLAnchorElement).getAttribute("href") || "";
          }
          return "";
        },
        filters: [{ name: "extDoubanId" }],
      },
      ext_imdb: {
        selector: ["span[data-imdbid]", "a[href*='imdb.com']"],
        elementProcess: (element: HTMLAnchorElement | HTMLSpanElement) => {
          if (element.tagName.toLowerCase() === "span") {
            return element.dataset.imdbid || "";
          } else if (element.tagName.toLowerCase() === "a") {
            return (element as HTMLAnchorElement).getAttribute("href") || "";
          }
          return "";
        },
        filters: [{ name: "extImdbId" }],
      },
      // 优惠标签在上游（include/functions.php 的 get_torrent_promotion_append）有两套渲染，按用户偏好
      // $CURUSER['appendpromotion'] 二选一：icon 模式出 <img class="pro_*">，word 模式出 <font class='*'>。
      // 偏好默认 icon，但用户可改成 word；且详情页（public/details.php）是写死 word 的，所以两套都得认。
      tags: [
        { name: "H&R", selector: "img.hitandrun", color: "black" },
        { name: "Free", selector: "img.pro_free, font.free", color: "blue" },
        { name: "2xFree", selector: "img.pro_free2up, font.twoupfree", color: "green" },
        { name: "2xUp", selector: "img.pro_2up, font.twoup", color: "lime" },
        { name: "2x50%", selector: "img.pro_50pctdown2up, font.twouphalfdown", color: "light-green" },
        { name: "30%", selector: "img.pro_30pctdown, font.thirtypercent", color: "indigo" },
        { name: "50%", selector: "img.pro_50pctdown, font.halfdown", color: "deep-orange-darken-1" },
        // 「热门」是选种标记（上游 picktype=hot），不是优惠，单独一条
        { name: "Hot", selector: "font.hot", color: "yellow-lighten-1" },
      ],
    },
  },

  list: [
    {
      urlPattern: ["/torrents.php", "/special.php"],
    },
    userDetailsListMetadata,
  ],

  detail: {
    urlPattern: ["/details.php"],

    selectors: {
      title: {
        selector: ["h1#top", "html > body > title"],
        switchFilters: {
          "h1#top": [
            (title: string) => {
              // ^(.+?)\u00A0\u00A0\u00A0.+$
              let titleMatch = title.match(/^(.+?)\u00A0+.+$/);
              if (titleMatch && titleMatch.length >= 2) {
                return titleMatch[1].trim();
              }
              return title;
            },
          ],

          "html > body > title": [
            (title: string) => {
              // {siteName} :: 种子详情 "{torrentName}" - Powered by NexusPHP
              let titleMatch = title.match(/"(.+)" - Powered by NexusPHP$/);
              if (titleMatch && titleMatch.length >= 3) {
                return titleMatch[2].trim();
              }
              return title;
            },
          ],
        },
      },
      link: {
        selector: [
          'a[href*="download.php?id="][href*="&downhash="]',
          'a[href*="download.php?id="][href*="&passkey="]',
          'a[href*="download.php?downhash="]',
          // 如果上面三个都没拿到，则尝试使用nphp默认的下载链接selector
          'a[href*="download.php?id="]',
        ],
        attr: "href",
      },
    },
  },

  userInfo: {
    /**
     * 我们认为NPHP站的 id 的情况永远不变（实质上对于所有站点都应该是这样的）
     * 部分 NPHP 站点允许修改 name，所以 name 不能视为不变 ！！！
     */
    pickLast: ["id"],
    selectors: {
      // "page": "/index.php",
      id: {
        selector: baseUserIdSelector,
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },

      // "page": "/userdetails.php?id=$user.id$",
      name: {
        selector: baseUserIdSelector,
      },
      messageCount: {
        text: 0,
        selector: "td[style*='background: red'] a[href*='messages.php']",
        filters: [
          (query: string | number) => {
            const queryMatch = String(query || "").match(/(\d+)/); // query 有时会直接传入 0
            return queryMatch && queryMatch.length >= 2 ? parseInt(queryMatch[1]) : 0;
          },
        ],
      },
      uploaded: {
        text: 0,
        selector: [
          "td.rowhead:contains('传输') + td",
          "td.rowhead:contains('傳送') + td",
          "td.rowhead:contains('Transfers') + td",
          "td.rowfollow:contains('分享率')",
        ],
        filters: [
          (query: string) => {
            const queryMatch = query.replace(/,/g, "").match(/(上[传傳]量|Uploaded).+?([\d.]+ ?[ZEPTGMK]?i?B)/);
            return queryMatch && queryMatch.length === 3 ? parseSizeString(queryMatch[2]) : 0;
          },
        ],
      },
      trueUploaded: {
        text: 0,
        selector: [
          "td.rowhead:contains('传输') + td",
          "td.rowhead:contains('傳送') + td",
          "td.rowhead:contains('Transfers') + td",
          "td.rowfollow:contains('分享率')",
        ],
        filters: [
          (query: string) => {
            const queryMatch = query
              .replace(/,/g, "")
              .match(/((?:实际|真实)上传量|(?:實際|真實)上傳量|(?:Real|Actual) Uploaded).+?([\d.]+ ?[ZEPTGMK]?i?B)/);
            return queryMatch && queryMatch.length === 3 ? parseSizeString(queryMatch[2]) : 0;
          },
        ],
      },
      downloaded: {
        text: 0,
        selector: [
          "td.rowhead:contains('传输') + td",
          "td.rowhead:contains('傳送') + td",
          "td.rowhead:contains('Transfers') + td",
          "td.rowfollow:contains('分享率')",
        ],
        filters: [
          (query: string) => {
            const queryMatch = query.replace(/,/g, "").match(/(下[载載]量|Downloaded).+?([\d.]+ ?[ZEPTGMK]?i?B)/);
            return queryMatch && queryMatch.length === 3 ? parseSizeString(queryMatch[2]) : 0;
          },
        ],
      },
      trueDownloaded: {
        text: 0,
        selector: [
          "td.rowhead:contains('传输') + td",
          "td.rowhead:contains('傳送') + td",
          "td.rowhead:contains('Transfers') + td",
          "td.rowfollow:contains('分享率')",
        ],
        filters: [
          (query: string) => {
            const queryMatch = query
              .replace(/,/g, "")
              .match(/((?:实际|真实)下载量|(?:實際|真實)下載量|(?:Real|Actual) Downloaded).+?([\d.]+ ?[ZEPTGMK]?i?B)/);
            return queryMatch && queryMatch.length === 3 ? parseSizeString(queryMatch[2]) : 0;
          },
        ],
      },
      levelName: {
        selector: [
          "td.rowhead:contains('等级') + td > img",
          "td.rowhead:contains('等級')  + td > img",
          "td.rowhead:contains('Class')  + td > img",
        ],
        attr: "title",
      },
      isDonor: {
        text: false,
        selector: ["h1:has(img[src^='pic/flag']) img[alt='Donor']"],
        elementProcess: () => true,
      },
      bonus: createUserBonusSelectorFn([
        // 官方语言包
        // refs: https://github.com/search?q=repo%3Axiaomlove%2Fnexusphp+row_karma_points+path%3A%2F%5Elang%5C%2F%2F&type=code
        "魔力值",
        "Karma Points",
        // "Karma Poeng",
        // "Punti Karma",
        // "Pontos de Karma",
        // "Karma body",
        // "Karma Punten",
        // "Punkty Karmy",
        // "Karma Punkte",
        // "Karma Pisteet",
        // "Очки Кармы",
        // "Puncte Karma",
        // "Πόντοι Κάρμα",
        // "Karma Poäng",
        // "カルマポイント",

        // 特殊站点适配（此处仅保留因历史原因遗留的适配，其他请在站点配置中覆写）
        // "麦粒", // nwsuaf6 ( dead )
        "星焱", // tmpt
        "魅力值",
        "沙粒",

        // 回落 fallback
        "魔力",
      ]),
      seedingBonus: createUserBonusSelectorFn(["做种积分", "Seeding Points", "做種積分", "保种积分"]),
      joinTime: {
        selector: ["td.rowhead:contains('加入日期') + td", "td.rowhead:contains('Join'):contains('date') + td"],
        filters: [
          (query: string) => {
            query = query.split(" (")[0];
            return parseValidTimeString(query);
          },
        ],
      },
      hnrPreWarning: {
        // example: H&R: 2/1/5
        text: 0,
        selector: ["#info_block a[href*='myhr.php']:last"],
        filters: [
          (query: string | number) => {
            const queryMatch = String(query || "").match(/\d+/);
            return queryMatch && queryMatch.length >= 1 ? parseInt(queryMatch[0]) : 0;
          },
        ],
      },
      hnrUnsatisfied: {
        text: 0,
        selector: ["#info_block a[href*='myhr.php']:last"],
        filters: [
          (query: string | number) => {
            const queryMatch = String(query || "").match(/\d+\s*\/\s*(\d+)/);
            return queryMatch && queryMatch.length >= 2 ? parseInt(queryMatch[1]) : 0;
          },
        ],
      },

      bonusPerHour: {
        selector: [
          "#outer td[rowspan]",
          "div:contains('你当前每小时能获取'):last",
          "div:contains('You are currently getting'):last",
          "div:contains('你當前每小時能獲取'):last",
        ],
        filters: [{ name: "parseNumber" }],
      },

      lastAccessAt: {
        selector: [
          "td.rowhead:contains('最近动向') + td",
          "td.rowhead:contains('最近動向') + td",
          "td.rowhead:contains('Last Action') + td",
        ],
        filters: [{ name: "split", args: ["(", 0] }, { name: "parseTime" }],
      },

      /**
       * 如果指定 seeding 和 seedingSize，则会尝试从 "/userdetails.php?id=$user.id$" 页面获取，
       * 否则将使用方法 parseUserInfoForSeedingStatus 进行获取
       *
       */
      // seeding: { }
      // seedingSize: { }
    },
    process: [
      {
        requestConfig: { url: "/index.php", responseType: "document" },
        fields: ["id"],
      },
      {
        requestConfig: { url: "/userdetails.php", responseType: "document" },
        assertion: { id: "params.id" },
        fields: [
          "name",
          "messageCount",
          "uploaded",
          "trueUploaded",
          "downloaded",
          "trueDownloaded",
          "levelName",
          "bonus",
          "seedingBonus",
          "joinTime",
          "seeding",
          "seedingSize",
          "hnrUnsatisfied",
          "hnrPreWarning",
          "lastAccessAt",
          "isDonor",
        ],
      },
      {
        requestConfig: { url: "/mybonus.php", responseType: "document" },
        fields: ["bonusPerHour", "seedingBonusPerHour"],
      },
    ],
    /**
     * donorConfig 配置捐赠者（黄星）的特殊权限
     * - isAccountKept: false（NexusPHP 默认黄星不免疫不活跃）
     * - bonusPerHourMultiplier: 2（NexusPHP 默认时魔 2 倍） 站点配置中，如果能直接使用 selector 选出正确的时魔，则此系数应设为 1
     */
    donorConfig: {
      isAccountKept: false,
      bonusPerHourMultiplier: 2,
    },
  },
};

export default class NexusPHP extends PrivateSite {
  protected guessSearchFieldIndexConfig(): Record<string, string[]> {
    return {
      author: ['a[href*="sort=9"]'], // 发布者
      comments: ["img.comments"], // 评论数
      completed: ["img.snatched"], // 完成数
      leechers: ["img.leechers"], // 下载数
      seeders: ["img.seeders"], // 种子数
      size: ["img.size"], // 大小
      time: ["img.time"], // 发布时间 （仅生成 selector， 后面会覆盖）
    } as Record<keyof ITorrent, string[]>;
  }

  protected get customTagsLocaterSelector(): string {
    return "table.torrentname";
  }

  public override async transformSearchPage(
    doc: Document | object | any,
    searchConfig: ISearchInput,
  ): Promise<ITorrent[]> {
    const { keywords, searchEntry, requestConfig } = searchConfig;

    // 返回是 Document 的情况才自动生成 row 选择器以及其他属性的选择器
    if (doc instanceof Document) {
      // 如果配置文件没有传入 search 的选择器，则我们自己生成
      const legacyTableSelector = "table.torrents:last";

      // 对于NPHP，一般来说，表的第一行应该是标题行，即 `> tbody > tr:nth-child(1)` ，但是也有部分站点为 `> thead > tr`
      const legacyTableHasThead = Sizzle(`${legacyTableSelector} > thead > tr`, doc).length > 0;

      if (!searchEntry!.selectors!.rows) {
        searchEntry!.selectors!.rows = {
          // 对于有thead的站点，认为 > tbody > tr 均为种子信息，而无 thead 的站点则为 > tbody > tr:gt(0)
          selector: `${legacyTableSelector} > tbody > tr` + (legacyTableHasThead ? "" : ":gt(0)"),
        };
      }

      // 开始遍历我们的head行，并设置其他参数
      const headSelector =
        legacyTableSelector + (legacyTableHasThead ? " > thead > tr > th" : " > tbody > tr:eq(0) > td");
      const headAnother = Sizzle(headSelector, doc) as HTMLElement[];
      headAnother.forEach((element, elementIndex) => {
        // 比较好处理的一些元素，都是可以直接获取的
        let updateSelectorField;
        if (/(cat|类型|類型|分类|分類|Тип)/gi.test(element.innerText)) {
          updateSelectorField = "category";
        } else {
          for (const [dectField, dectSelector] of Object.entries(this.guessSearchFieldIndexConfig())) {
            for (const dectFieldElement of dectSelector) {
              if (Sizzle(dectFieldElement, element).length > 0) {
                updateSelectorField = dectField;
                break;
              }
            }
          }
        }

        if (updateSelectorField) {
          // @ts-ignore
          searchEntry.selectors[updateSelectorField] = toMerged(
            {
              selector: [`> td:eq(${elementIndex})`],
            },
            // @ts-ignore
            searchEntry.selectors[updateSelectorField] || {},
          );
        }
      });
    }

    // !!! 其他一些比较难处理的，我们把他 hack 到 parseWholeTorrentFromRow 中 !!!
    return await super.transformSearchPage(doc, { keywords, searchEntry, requestConfig });
  }

  protected isUserDetailsPageUrl(url: string): boolean {
    return /\/userdetails\.php\b/i.test(url);
  }

  /**
   * 在 NexusPHP userdetails.php 中定位 5 类可展开的用户种子列表容器（发布/做种/下载/完成/未完成）。
   * 同时兼容新版（带 `data-type`）与旧版（仅 `id="ka".."ka4"` 或 `getusertorrentlistajax(...)` 调用）。
   */
  protected discoverUserTorrentSectionContainers(
    doc: Document,
  ): Array<{ type: TNexusUserTorrentSectionType; container: HTMLElement; label: string }> {
    const foundByElement = new Map<HTMLElement, TNexusUserTorrentSectionType>();

    // 1. 优先从页面上的 getusertorrentlistajax(userid, type, blockid) 调用反推精确容器
    const ajaxLinks = doc.querySelectorAll("a[href*='getusertorrentlistajax'], a[onclick*='getusertorrentlistajax']");
    ajaxLinks.forEach((link) => {
      const source = `${link.getAttribute("href") || ""} ${link.getAttribute("onclick") || ""}`;
      const match = source.match(USER_TORRENT_AJAX_CALL_REGEX);
      if (!match) return;
      const type = match[1].toLowerCase() as TNexusUserTorrentSectionType;
      const blockId = match[2];
      const container = doc.getElementById(blockId);
      if (container && !foundByElement.has(container)) {
        foundByElement.set(container, type);
      }
    });

    // 2. 检查带 data-type 属性的容器（NexusPHP php8+）
    doc.querySelectorAll<HTMLElement>("div[data-type]").forEach((el) => {
      const dataType = (el.dataset.type || "").toLowerCase();
      if (NEXUS_USER_TORRENT_SECTION_TYPE_SET.has(dataType) && !foundByElement.has(el)) {
        foundByElement.set(el, dataType as TNexusUserTorrentSectionType);
      }
    });

    // 3. 回落到经典 NexusPHP 固定容器 id（ka / ka1 / ka2 / ka3 / ka4）
    for (const def of NEXUS_USER_TORRENT_SECTION_DEFAULTS) {
      const container = doc.getElementById(def.containerId);
      if (container && !foundByElement.has(container)) {
        foundByElement.set(container, def.type);
      }
    }

    const fallbackLabelMap = new Map(NEXUS_USER_TORRENT_SECTION_DEFAULTS.map((d) => [d.type, d.fallbackLabel]));

    return Array.from(foundByElement.entries())
      .map(([container, type]) => {
        // 读取同行的 <td class="rowhead"> 文本作为区块名称，天然适配站点的中/繁/英文界面
        let label = "";
        const row = container.closest("tr");
        if (row) {
          const firstCell = row.querySelector<HTMLElement>(":scope > td.rowhead, :scope > th.rowhead, :scope > td");
          if (firstCell && !firstCell.contains(container)) {
            label = (firstCell.textContent || "").replace(/\s+/g, " ").trim();
          }
        }
        return {
          type,
          container,
          label: label || fallbackLabelMap.get(type) || type,
        };
      })
      .sort((a, b) => NEXUS_USER_TORRENT_SECTION_ORDER[a.type] - NEXUS_USER_TORRENT_SECTION_ORDER[b.type]);
  }

  protected isUserTorrentSectionExpanded(container: HTMLElement): boolean {
    if (isHiddenElement(container)) return false;
    const parentRow = container.closest("tr");
    if (parentRow && isHiddenElement(parentRow as HTMLElement)) return false;
    return true;
  }

  protected findUserTorrentTableAndRows(container: HTMLElement): {
    table: HTMLTableElement;
    headerCells: HTMLElement[];
    dataRows: HTMLElement[];
    uniqueCount: number;
  } | null {
    const tables = Array.from(container.querySelectorAll("table"));
    for (const table of tables) {
      if (table.classList.contains("torrentname")) continue;

      const theadRows = Sizzle("> thead > tr", table) as HTMLElement[];
      const tbodyRows = Sizzle("> tbody > tr", table) as HTMLElement[];
      const directRows = tbodyRows.length > 0 ? tbodyRows : (Sizzle("> tr", table) as HTMLElement[]);

      if (directRows.length === 0) continue;

      let headerCells: HTMLElement[] = [];
      let candidateRows: HTMLElement[] = directRows;

      if (theadRows.length > 0) {
        headerCells = Sizzle("> th, > td", theadRows[theadRows.length - 1]) as HTMLElement[];
      } else if (
        directRows[0].querySelector("td.colhead, th") ||
        !directRows[0].querySelector("a[href*='details.php?id=']")
      ) {
        headerCells = Sizzle("> th, > td", directRows[0]) as HTMLElement[];
        candidateRows = directRows.slice(1);
      }

      const dataRows = candidateRows.filter((tr) => !!tr.querySelector("a[href*='details.php?id=']"));
      if (dataRows.length === 0) continue;

      // 统计去重后的种子数量（同一用户在多客户端做种同一资源时，peers 表可能返回重复行）
      const uniqueIds = new Set<string>();
      for (const row of dataRows) {
        const href = row.querySelector("a[href*='details.php?id=']")?.getAttribute("href") || "";
        const idMatch = href.match(/[?&]id=(\d+)/);
        if (idMatch?.[1]) {
          uniqueIds.add(idMatch[1]);
        }
      }

      return {
        table: table as HTMLTableElement,
        headerCells,
        dataRows,
        uniqueCount: uniqueIds.size || dataRows.length,
      };
    }

    return null;
  }

  protected async parseUserTorrentSectionContainer(
    container: HTMLElement,
    sectionType: TNexusUserTorrentSectionType,
    pageUrl: string,
  ): Promise<ITorrent[]> {
    const found = this.findUserTorrentTableAndRows(container);
    if (!found) return [];

    const { headerCells, dataRows } = found;

    // 按表头动态推导各列索引，同时兼容 NexusPHP 1.5（无发布时间列）与 1.8+/php8（含发布时间/客户端/IP/操作列）
    let categoryIdx = -1;
    let titleIdx = -1;
    let timeIdx = -1;
    let sizeIdx = -1;
    let seedersIdx = -1;
    let leechersIdx = -1;
    let completedIdx = -1;
    let uploadedIdx = -1;
    let downloadedIdx = -1;
    let trueUploadedIdx = -1;
    let trueDownloadedIdx = -1;
    let ratioIdx = -1;
    let seedingTimeIdx = -1;
    let leechingTimeIdx = -1;
    let completedAtIdx = -1;

    headerCells.forEach((cell, idx) => {
      const text = (cell.textContent || "").replace(/\s+/g, " ").trim();

      if (sizeIdx === -1 && Sizzle("img.size", cell).length > 0) {
        sizeIdx = idx;
      } else if (seedersIdx === -1 && Sizzle("img.seeders", cell).length > 0) {
        seedersIdx = idx;
      } else if (leechersIdx === -1 && Sizzle("img.leechers", cell).length > 0) {
        leechersIdx = idx;
      } else if (completedIdx === -1 && Sizzle("img.snatched", cell).length > 0) {
        completedIdx = idx;
      } else if (timeIdx === -1 && Sizzle("img.time", cell).length > 0) {
        timeIdx = idx;
      } else if (categoryIdx === -1 && /(cat|type|类型|類型|分类|分類|类别|類別|Тип)/i.test(text)) {
        categoryIdx = idx;
      } else if (titleIdx === -1 && /(name|title|标题|標題|种子|種子|名称|名稱)/i.test(text)) {
        titleIdx = idx;
      } else if (
        timeIdx === -1 &&
        /(^added$|发布时间|發佈時間|添加时间|添加時間|存活时间|存活時間|上传时间|上傳時間)/i.test(text)
      ) {
        timeIdx = idx;
      } else if (sizeIdx === -1 && /^(size|大小|体积|體積)$/i.test(text)) {
        sizeIdx = idx;
      } else if (seedersIdx === -1 && /^(seeders?|做种数|做種數|种子数|種子數|做种|做種)$/i.test(text)) {
        seedersIdx = idx;
      } else if (leechersIdx === -1 && /^(leechers?|下载数|下載數|吸血)$/i.test(text)) {
        leechersIdx = idx;
      } else if (completedIdx === -1 && /^(snatched|完成数|完成數)$/i.test(text)) {
        completedIdx = idx;
      } else if (
        trueUploadedIdx === -1 &&
        /^(?:实际|實際|真实|真實|real|actual)\s*(?:上传|上傳|upload(?:ed)?)(?:量)?$/i.test(text)
      ) {
        trueUploadedIdx = idx;
      } else if (
        trueDownloadedIdx === -1 &&
        /^(?:实际|實際|真实|真實|real|actual)\s*(?:下载|下載|download(?:ed)?)(?:量)?$/i.test(text)
      ) {
        trueDownloadedIdx = idx;
      } else if (
        uploadedIdx === -1 &&
        /^(?:(?:计算|計算|有效|账面|賬面|计入|計入|已|credited)\s*)?(?:上传|上傳|upload(?:ed)?)(?:量)?$/i.test(text)
      ) {
        uploadedIdx = idx;
      } else if (
        downloadedIdx === -1 &&
        /^(?:(?:计算|計算|有效|账面|賬面|计入|計入|已|credited)\s*)?(?:下载|下載|download(?:ed)?)(?:量)?$/i.test(text)
      ) {
        downloadedIdx = idx;
      } else if (
        ratioIdx === -1 &&
        /^(?:(?:实际|實際|真实|真實|计算|計算|real|actual|credited)\s*)?(?:ratio|分享率|比率)$/i.test(text)
      ) {
        ratioIdx = idx;
      } else if (seedingTimeIdx === -1 && /^(se\.?\s*time|seeding\s*time|做种时间|做種時間)$/i.test(text)) {
        seedingTimeIdx = idx;
      } else if (leechingTimeIdx === -1 && /^(le\.?\s*time|leeching\s*time|下载时间|下載時間)$/i.test(text)) {
        leechingTimeIdx = idx;
      } else if (completedAtIdx === -1 && /^(time\s*completed|completed\s*at|完成时间|完成時間)$/i.test(text)) {
        completedAtIdx = idx;
      }
    });

    // 若表头缺少标准标记，回落按首行数据列内容探测体积列
    if (sizeIdx === -1 && dataRows.length > 0) {
      const firstRowCells = Sizzle("> td", dataRows[0]) as HTMLElement[];
      for (let i = 0; i < firstRowCells.length; i++) {
        if (i === categoryIdx || i === titleIdx) continue;
        const cellText = (firstRowCells[i].textContent || "").replace(/\s+/g, " ").trim();
        if (sizePattern.test(cellText)) {
          sizeIdx = i;
          break;
        }
      }
    }

    if (categoryIdx === -1 && titleIdx !== 0) {
      categoryIdx = 0;
    }

    const titleLinkSelectors = [
      ...(titleIdx >= 0
        ? [
            `> td:eq(${titleIdx}) a[href*='details.php?id='][title]`,
            `> td:eq(${titleIdx}) a[href*='details.php?id=']:has(b)`,
            `> td:eq(${titleIdx}) a[href*='details.php?id=']`,
          ]
        : []),
      "a[href*='details.php?id='][title]",
      "a[href*='details.php?id=']:has(b)",
      "a[href*='details.php?id=']",
    ];

    const isHtmlSearch =
      !this.metadata.search?.requestConfig?.responseType ||
      this.metadata.search.requestConfig.responseType === "document";
    const tagSelectors =
      isHtmlSearch && this.metadata.search?.selectors?.tags?.length
        ? this.metadata.search.selectors.tags
        : SchemaMetadata.search.selectors!.tags!;

    const selectors: TSchemaMetadataListSelectors = {
      id: {
        selector: titleLinkSelectors,
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      url: {
        selector: titleLinkSelectors,
        attr: "href",
        filters: [
          { name: "querystring", args: ["id"] },
          { name: "prepend", args: ["/details.php?id="] },
        ],
      },
      link: {
        selector: ['a[href*="download.php?id="]'],
        attr: "href",
        text: "",
      },
      title: {
        selector: titleLinkSelectors,
        text: "",
        elementProcess: (element: HTMLElement) => (element.getAttribute("title") || element.textContent || "").trim(),
      },
      subTitle: {
        selector: titleLinkSelectors,
        text: "",
        elementProcess: subTitleRemoveExtraElement(["a, span, img"], true),
      },
      tags: tagSelectors,
    };

    if (categoryIdx >= 0) {
      selectors.category = {
        text: "Other",
        selector: [`> td:eq(${categoryIdx}) a:first`, `> td:eq(${categoryIdx})`],
        elementProcess: SchemaMetadata.search.selectors!.category!.elementProcess,
      };
    }

    if (timeIdx >= 0) {
      selectors.time = {
        selector: [`> td:eq(${timeIdx})`],
        text: "",
        elementProcess: (element: HTMLElement) => {
          let time: number | string = "";
          try {
            const accurateTime = element.querySelector("span[title], time[title]");
            if (accurateTime) {
              time = accurateTime.getAttribute("title") || "";
            } else {
              time = extractContent(element.innerHTML.replace(/<br\s*\/?>/gi, " "));
            }
            if (time.match(/\d+[分时天月年]/g)) {
              time = parseTimeToLiveToDate(time);
            } else if (time) {
              time = parseValidTimeString(time);
            }
          } catch {}
          return time;
        },
      };
    }

    if (sizeIdx >= 0) {
      selectors.size = {
        selector: [`> td:eq(${sizeIdx})`],
        filters: [{ name: "parseSize" }],
      };
    }

    if (seedersIdx >= 0) {
      selectors.seeders = { selector: [`> td:eq(${seedersIdx})`] };
    }

    if (leechersIdx >= 0) {
      selectors.leechers = { selector: [`> td:eq(${leechersIdx})`] };
    }

    if (completedIdx >= 0) {
      selectors.completed = { selector: [`> td:eq(${completedIdx})`] };
    }

    if (uploadedIdx >= 0) {
      selectors.uploaded = {
        selector: [`> td:eq(${uploadedIdx})`],
        filters: [{ name: "parseSize" }],
      };
    }

    if (downloadedIdx >= 0) {
      selectors.downloaded = {
        selector: [`> td:eq(${downloadedIdx})`],
        filters: [{ name: "parseSize" }],
      };
    }

    if (trueUploadedIdx >= 0) {
      selectors.trueUploaded = {
        selector: [`> td:eq(${trueUploadedIdx})`],
        filters: [{ name: "parseSize" }],
      };
    }

    if (trueDownloadedIdx >= 0) {
      selectors.trueDownloaded = {
        selector: [`> td:eq(${trueDownloadedIdx})`],
        filters: [{ name: "parseSize" }],
      };
    }

    if (ratioIdx >= 0) {
      selectors.ratio = {
        selector: [`> td:eq(${ratioIdx})`],
        text: "",
        filters: [
          (query: string) => {
            const raw = String(query || "").trim();
            if (!raw || raw === "---" || raw === "-") return "";
            if (/^(?:inf\.?|∞|无限|無限)$/i.test(raw)) return Infinity;
            const num = parseFloat(raw.replace(/,/g, ""));
            return Number.isFinite(num) ? num : raw;
          },
        ],
      };
    }

    if (seedingTimeIdx >= 0) {
      selectors.seedingTime = {
        selector: [`> td:eq(${seedingTimeIdx})`],
        text: "",
        elementProcess: (element: HTMLElement) => extractContent(element.innerHTML.replace(/<br\s*\/?>/gi, " ")).trim(),
      };
    }

    if (leechingTimeIdx >= 0) {
      selectors.leechingTime = {
        selector: [`> td:eq(${leechingTimeIdx})`],
        text: "",
        elementProcess: (element: HTMLElement) => extractContent(element.innerHTML.replace(/<br\s*\/?>/gi, " ")).trim(),
      };
    }

    if (completedAtIdx >= 0) {
      selectors.completedAt = {
        selector: [`> td:eq(${completedAtIdx})`],
        text: "",
        elementProcess: (element: HTMLElement) => {
          let raw: number | string = "";
          try {
            const accurateTime = element.querySelector("span[title], time[title]");
            if (accurateTime) {
              raw = accurateTime.getAttribute("title") || "";
            } else {
              raw = extractContent(element.innerHTML.replace(/<br\s*\/?>/gi, " "));
            }
            if (!raw || /^-+$/.test(raw.trim())) return "";
            const parsed = raw.match(/\d+[分时天月年]/g) ? parseTimeToLiveToDate(raw) : parseValidTimeString(raw);
            if (typeof parsed === "number" && Number.isFinite(parsed)) {
              return this.metadata.timezoneOffset ? parseTimeWithZone(parsed, this.metadata.timezoneOffset) : parsed;
            }
          } catch {}
          return "";
        },
      };
    }

    const getInitialTorrentBySection = (): Partial<ITorrent> => {
      switch (sectionType) {
        case "seeding":
          return { status: ETorrentStatus.seeding, progress: 100 };
        case "leeching":
          return { status: ETorrentStatus.downloading };
        case "completed":
          return { status: ETorrentStatus.completed, progress: 100 };
        case "incomplete":
          return { status: ETorrentStatus.inactive };
        case "uploaded":
        default:
          return { status: ETorrentStatus.unknown };
      }
    };

    const searchConfig: ISearchInput = {
      searchEntry: { selectors },
      requestConfig: { url: pageUrl },
    };

    const torrents: ITorrent[] = [];
    const seenIds = new Set<string>();

    for (const row of dataRows) {
      try {
        const torrent = (await this.parseWholeTorrentFromRow(
          getInitialTorrentBySection(),
          row,
          searchConfig,
        )) as ITorrent;

        // 无显式下载链接时删除空串，交由 getTorrentDownloadLink 按站点规则补全
        if (!torrent.link) {
          delete torrent.link;
        }
        if ((torrent.completedAt as unknown as string) === "") {
          delete torrent.completedAt;
        }
        if (torrent.ratio === "") {
          delete torrent.ratio;
        }

        const idKey = String(torrent.id ?? "").trim();
        if (!idKey || !torrent.title || seenIds.has(idKey)) continue;

        seenIds.add(idKey);
        torrents.push(torrent);
      } catch (e) {
        console.error(`[PTD] site '${this.name}' parseUserTorrentSectionContainer row error:`, e, row);
      }
    }

    return torrents;
  }

  protected resolveDocumentUrl(doc: Document): string {
    const docUrl = doc.URL && doc.URL !== "about:blank" ? doc.URL : "";
    return docUrl || (typeof location !== "undefined" ? location.href : this.url);
  }

  public override getExpandableListSections(doc: Document): IExpandableTorrentListSection[] {
    const pageUrl = this.resolveDocumentUrl(doc);
    if (!this.isUserDetailsPageUrl(pageUrl)) {
      return [];
    }

    const sections: IExpandableTorrentListSection[] = [];
    for (const { type, container, label } of this.discoverUserTorrentSectionContainers(doc)) {
      if (!this.isUserTorrentSectionExpanded(container)) continue;

      const found = this.findUserTorrentTableAndRows(container);
      if (!found || found.uniqueCount === 0) continue;

      sections.push({
        key: type,
        label,
        container,
        table: found.table,
        count: found.uniqueCount,
      });
    }

    return sections;
  }

  public override async transformListSection(
    section: Pick<IExpandableTorrentListSection, "key" | "label" | "container">,
    pageUrl: string = typeof location !== "undefined" ? location.href : this.url,
  ): Promise<ITorrent[]> {
    const sectionType = NEXUS_USER_TORRENT_SECTION_TYPE_SET.has(section.key)
      ? (section.key as TNexusUserTorrentSectionType)
      : "seeding";
    return await this.parseUserTorrentSectionContainer(section.container, sectionType, pageUrl);
  }

  public override async transformListPage(doc: Document): Promise<IParsedTorrentListPage> {
    const parsedListPageUrl = this.resolveDocumentUrl(doc);
    if (!this.isUserDetailsPageUrl(parsedListPageUrl)) {
      return await super.transformListPage(doc);
    }

    const sections: IParsedTorrentListSection[] = [];
    const mergedById = new Map<string, ITorrent>();

    for (const { type, container, label } of this.discoverUserTorrentSectionContainers(doc)) {
      if (!this.isUserTorrentSectionExpanded(container)) continue;

      const sectionTorrents = await this.parseUserTorrentSectionContainer(container, type, parsedListPageUrl);
      if (sectionTorrents.length === 0) continue;

      sections.push({
        key: type,
        label,
        torrents: sectionTorrents,
      });

      for (const torrent of sectionTorrents) {
        const idKey = String(torrent.id);
        const existing = mergedById.get(idKey);
        if (!existing) {
          mergedById.set(idKey, torrent);
        } else {
          // 多个区块同时展开出现重复种子时，保留状态语义更强的条目（做种 > 下载 > 完成 > 未完成 > 未知）
          const existingPrio = TORRENT_STATUS_PRIORITY[existing.status ?? ETorrentStatus.unknown] ?? 0;
          const nextPrio = TORRENT_STATUS_PRIORITY[torrent.status ?? ETorrentStatus.unknown] ?? 0;
          if (nextPrio > existingPrio) {
            mergedById.set(idKey, {
              ...existing,
              ...torrent,
              seeders: torrent.seeders ?? existing.seeders,
              leechers: torrent.leechers ?? existing.leechers,
              completed: torrent.completed ?? existing.completed,
            });
          }
        }
      }
    }

    return {
      keywords: "",
      torrents: Array.from(mergedById.values()),
      sections,
    };
  }

  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    let flushUserInfo = await super.getUserInfoResult(lastUserInfo);

    // 导入用户做种信息
    if (
      flushUserInfo.status === EResultParseStatus.success &&
      (typeof flushUserInfo.seeding === "undefined" || typeof flushUserInfo.seedingSize === "undefined")
    ) {
      await this.sleepAction(this.metadata.userInfo?.requestDelay);
      flushUserInfo = (await this.parseUserInfoForSeedingStatus(flushUserInfo)) as IUserInfo;
    }

    // 导入用户发布信息
    if (flushUserInfo.status === EResultParseStatus.success && typeof flushUserInfo.uploads === "undefined") {
      await this.sleepAction(this.metadata.userInfo?.requestDelay);
      flushUserInfo = (await this.parseUserInfoForUploads(flushUserInfo)) as IUserInfo;
    }

    // 处理捐赠者的特殊配置
    if (flushUserInfo.status === EResultParseStatus.success) {
      const donorConfig = this.metadata.userInfo?.donorConfig;
      if (flushUserInfo.isDonor === true && typeof flushUserInfo.bonusPerHour === "number") {
        const bonusPerHourMultiplier = donorConfig?.bonusPerHourMultiplier ?? 1;
        flushUserInfo.bonusPerHour *= bonusPerHourMultiplier;
      }
    }

    return flushUserInfo;
  }

  /**
   * 鉴于NexusPHP这里使用ajax交互，如果强行指定 responseType: 'document' ，
   * 由于返回字段并不是 valid-html, 此时会解析失败（即 data = undefined ），
   * 所以此处不指定 responseType，而是返回文本形式的 string，交由 getUserSeedingStatus
   * 生成 Document
   *
   * @param userId
   * @param type
   * @protected
   */
  protected async requestUserSeedingPage(userId: number, type: string = "seeding"): Promise<string | null> {
    const { data } = await this.request<string>({
      url: "/getusertorrentlistajax.php",
      params: { userid: userId, type },
    });
    return data || null;
  }

  protected async parseUserInfoForSeedingStatus(flushUserInfo: Partial<IUserInfo>): Promise<Partial<IUserInfo>> {
    const userId = flushUserInfo.id as number;
    const userSeedingRequestString = await this.requestUserSeedingPage(userId);

    let seedStatus = { seeding: 0, seedingSize: 0 };
    if (userSeedingRequestString && userSeedingRequestString?.includes("<table")) {
      const userSeedingDocument = createDocument(userSeedingRequestString);
      /**
       * #1060 HUDBT 等站点可能存在 seeding table 中也有 "xx | xx" 的文本，但并非我们需要的做种和做种大小信息
       * 所以需要找到和 table 平级的 div 中包含 " | " 的文本，才认为是我们需要的做种和做种大小信息
       * https://github.com/xiaomlove/nexusphp/blob/09b785902f5da87de7fa45dd5409eee37f78bc89/public/getusertorrentlistajax.php#L357-L358
       */
      const divSeeding = Sizzle("div:has( ~ table) > div:contains(' | ')", userSeedingDocument);
      if (divSeeding.length > 0 && divSeeding[0].textContent) {
        const seedingText = divSeeding[0].textContent.split("|");
        seedStatus.seeding = definedFilters.parseNumber(seedingText[0]);
        seedStatus.seedingSize = definedFilters.parseSize(seedingText[1]);
      } else {
        const trAnothers = Sizzle("table:last tr:not(:eq(0))", userSeedingDocument);
        if (trAnothers.length > 0) {
          seedStatus.seeding = trAnothers.length;

          // 根据自动判断应该用 td.rowfollow:eq(?)
          let sizeIndex = 2;
          const tdAnothers = Sizzle("> td", trAnothers[0]);
          for (let i = 0; i < tdAnothers.length; i++) {
            if (sizePattern.test((tdAnothers[i] as HTMLElement).innerText)) {
              sizeIndex = i;
              break;
            }
          }

          trAnothers.forEach((trAnother) => {
            const sizeSelector = Sizzle(`td:eq(${sizeIndex})`, trAnother)[0] as HTMLElement;
            seedStatus.seedingSize += parseSizeString(sizeSelector.innerText.trim());
          });
        }
      }
    }

    flushUserInfo = mergeWith(flushUserInfo, seedStatus, (objValue, srcValue) => {
      return typeof srcValue === "undefined" ? objValue : srcValue;
    });

    return flushUserInfo;
  }

  protected async parseUserInfoForUploads(flushUserInfo: Partial<IUserInfo>): Promise<Partial<IUserInfo>> {
    const userId = flushUserInfo.id as number;
    const userUploadsRequestString = await this.requestUserSeedingPage(userId, "uploaded");
    flushUserInfo.uploads = 0;

    if (
      // 先按关键字匹配
      userUploadsRequestString &&
      /<b>\d+<\/b>(条记录| records|條記錄)|No record.|没有记录|沒有記錄/.test(userUploadsRequestString)
    ) {
      flushUserInfo.uploads = Number(userUploadsRequestString.match(/<b>(\d+)<\/b>(条记录| records|條記錄)/)?.[1] ?? 0);
    } else if (userUploadsRequestString && userUploadsRequestString?.includes("<table")) {
      // 未匹配到关键字，则从表格中解析
      const userUploadsDocument = createDocument(userUploadsRequestString);
      const divSeeding = Sizzle("div:has( ~ table) > div:contains(' | ')", userUploadsDocument);
      if (divSeeding.length > 0 && divSeeding[0].textContent) {
        const seedingText = divSeeding[0].textContent.split("|");
        flushUserInfo.uploads = definedFilters.parseNumber(seedingText[0]);
      } else {
        const trAnothers = Sizzle("table:last tr:not(:eq(0))", userUploadsDocument);
        flushUserInfo.uploads = trAnothers.length;
      }
    }

    return flushUserInfo;
  }

  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: Element | Document,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    super.parseTorrentRowForTags(torrent, row, searchConfig);

    // 新版 NPHP 支持自定义的tag（userdetails.php 中没有 table.torrentname，无匹配时在当前行内回落查找）
    let customTags = row.querySelectorAll(
      `${this.customTagsLocaterSelector} span[style*='background-color'][style*='color'][title]`,
    );
    if (customTags.length === 0 && !row.querySelector(this.customTagsLocaterSelector)) {
      customTags = row.querySelectorAll("span[style*='background-color'][style*='color'][title]");
    }
    if (customTags.length > 0) {
      const tags: ITorrentTag[] = torrent.tags || [];
      customTags.forEach((element) => {
        const htmlElement = element as HTMLElement;
        const tagName = htmlElement.textContent;
        let tagColor = htmlElement.style.backgroundColor;

        // 处理渐变色 linear-gradient(45deg, rgb(248, 87, 86), rgb(249, 166, 95)) 的情况，取第一个非白色的 rgb 颜色作为标签颜色
        if (tagColor === "" && htmlElement.style.backgroundImage?.startsWith("linear-gradient")) {
          const gradientMatch = htmlElement.style.backgroundImage.match(/rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)/g);

          if (gradientMatch && gradientMatch.length > 0) {
            for (const rgb of gradientMatch) {
              // 简单的过滤掉白色
              if (rgb.trim() !== "rgb(255, 255, 255)") {
                tagColor = rgb.trim();
                break;
              }
            }
          }
        }

        if (tagName && tagColor) {
          tags.push({ name: tagName, color: tagColor });
        }
      });

      torrent.tags = tags;
    }

    return torrent;
  }

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    // 如果没有 link 属性，则尝试以 (url->)id->link 的方式生成
    if (!torrent.link) {
      if (!torrent.id && torrent.url) {
        const urlMatch = torrent.url.match(/[?&]id=(\d+)/);
        if (urlMatch && urlMatch.length >= 2) {
          torrent.id ??= urlMatch[1];
        }
      }

      if (torrent.id) {
        const mockRequestConfig = torrent.url?.startsWith("http") ? { url: torrent.url } : { baseURL: this.url };
        torrent.link = this.fixLink(`/download.php?id=${torrent.id}`, mockRequestConfig);
      }
    }

    // 对 NPHP 站点，如果前端拖拽功能发来的种子链接是 details.php?id=123 的形式，
    if (torrent.link && torrent.link.includes("/details.php")) {
      torrent.link = torrent.link.replace(/details\.php\?id=(\d+)/, "download.php?id=$1").replace(/&hit=1/, ""); // hit=1 是为了统计下载次数
    }

    return super.getTorrentDownloadLink(torrent);
  }
}

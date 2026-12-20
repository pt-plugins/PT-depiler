/**
 * @TVVaultAPI https://tv-vault.me/kb.php?id=61 (需登录；依据用户提供的接口文档摘录)
 * @JackettRemoval https://github.com/Jackett/Jackett/pull/12496
 *
 * TV-Vault 禁止自动抓取 HTML 页面，仅允许通过 `/xmlsearch.php` 的 XML API 搜索，且单次间隔需大于 5 分钟。
 *
 * 鉴权说明：
 * - 搜索请求必须携带 `torrent_pass`（实测 `xmlsearch.php` 认 `torrent_pass` / `authkey` / `auth`，
 *   忽略 `passkey` / `token`）；搜索不发送 `authkey`，避免其每周轮换失效后顶掉有效的 `torrent_pass`。
 * - 下载链接必须同时携带 `authkey` 与 `torrent_pass`（缺少 `authkey` 会触发站内异常访问警告），
 *   因此 `authkey` 留空时不输出 `torrent.link`。
 */
import type {
  ISearchCategoryOptions,
  ISearchEntryRequestConfig,
  ISearchResult,
  ISiteMetadata,
  ITorrent,
} from "../types";
import { EResultParseStatus } from "../types";
import PrivateSite from "../schemas/AbstractPrivateSite.ts";
import { createDocument, parseSizeString } from "../utils";

const SEARCH_INTERVAL_SECONDS = 5 * 60 + 1; // 站点要求两次 API 搜索间隔大于 5 分钟
let lastSearchAt = 0; // 运行期内共享的上次搜索时间（秒），用于阻止并发竞态

// 分类 ID 与筛选项来自 TV-Vault 搜索表单
const genres: ISearchCategoryOptions[] = [
  { name: "Action", value: 1 },
  { name: "Advertising", value: 2 },
  { name: "Animation", value: 3 },
  { name: "Chatshow", value: 4 },
  { name: "Comedy", value: 5 },
  { name: "Documentary", value: 6 },
  { name: "Drama", value: 7 },
  { name: "Family", value: 8 },
  { name: "Fantasy", value: 15 },
  { name: "Gameshow", value: 9 },
  { name: "Horror", value: 16 },
  { name: "Instructional", value: 18 },
  { name: "Music", value: 10 },
  { name: "Sci-Fi", value: 11 },
  { name: "Soap", value: 12 },
  { name: "Thriller", value: 13 },
  { name: "Western", value: 17 },
  { name: "Other", value: 14 },
];
const allowedGenreIds = new Set(genres.map(({ value }) => Number(value)));

const containerOptions = [
  "AVI",
  "MPG",
  "MKV",
  "MP4",
  "TS",
  "VOB/IFO",
  "m2ts/bdmv",
  "ISO",
  "Audio",
  "CBR",
  "ePUB",
  "PDF",
  "Subtitle",
  "Multiple",
  "Other",
];

type TRipFilterOption = string | { name: string; value: string };

const ripFilters: ReadonlyArray<{ key: string; name: string; options: readonly TRipFilterOption[] }> = [
  { key: "container", name: "Container", options: containerOptions },
  {
    key: "format",
    name: "Video format",
    options: [
      "XviD",
      "DivX",
      "H.264",
      "AV1",
      "VC-1",
      "H.265",
      "MPEG-2",
      "MPEG-1",
      "VP8/9",
      "Unknown",
      "Multiple",
      "Other",
      "",
    ],
  },
  {
    key: "aformat",
    name: "Audio format",
    options: [
      "AC3",
      "AAC",
      "DTS",
      "E-AC3",
      "MP3",
      "MP2",
      "FLAC",
      "(L)PCM",
      "Vorbis",
      "Opus",
      "Unknown",
      "Multiple",
      "Other",
      "",
    ],
  },
  {
    key: "media",
    name: "Media",
    options: [
      "DVD",
      "HDTV",
      "PDTV",
      "TV",
      "VHS",
      "Blu-ray",
      "HD-DVD",
      "LaserDisc",
      "Master",
      "Kinescope",
      "Web",
      "ScreenCap",
      "CD",
      "Scan",
      "Unknown",
      "Multiple",
      "Other",
    ],
  },
  {
    key: "hdrvideo",
    name: "High Dynamic Range",
    options: [
      { name: "No: 8-bit", value: "0" },
      { name: "All HDR types", value: "10" },
      { name: "General 10-bit", value: "1" },
      { name: "Dolby Vision", value: "3" },
      { name: "10-bit (via MediaInfo)", value: "2" },
      { name: "DoVi (via MediaInfo)", value: "4" },
    ],
  },
  {
    key: "subtitles",
    name: "Subtitles",
    options: [
      { name: "No Subs", value: "0" },
      { name: "Subs Avail", value: "1" },
      { name: "Autoset (MI)", value: "2" },
    ],
  },
  {
    key: "commentary",
    name: "Commentary",
    options: [
      { name: "No Comm", value: "0" },
      { name: "Comm Avail", value: "1" },
      { name: "Autoset (MI)", value: "2" },
    ],
  },
  { key: "excludecontainer", name: "Exclude Container", options: containerOptions },
  {
    key: "order_by",
    name: "Order by",
    options: [
      { name: "Name", value: "s1" },
      { name: "Year", value: "s2" },
      { name: "Added", value: "s3" },
      { name: "Size", value: "s4" },
      { name: "Snatched", value: "s5" },
      { name: "Seeders", value: "s6" },
      { name: "Leechers", value: "s7" },
      { name: "Comments", value: "s8" },
    ],
  },
  {
    key: "order_way",
    name: "Order direction",
    options: [
      { name: "Descending", value: "desc" },
      { name: "Ascending", value: "asc" },
    ],
  },
];

const ripFilterValues = new Map<string, Set<string>>(
  ripFilters.map(({ key, options }) => [
    key,
    new Set(options.map((option) => (typeof option === "string" ? option : option.value))),
  ]),
);
const knownRipValues = (["container", "format", "aformat", "media"] as const).map((key) => ripFilterValues.get(key)!);

const DETAIL_FIELDS = ["details", "detailsurl", "link", "url"];
const RIP_CONTAINER_RE = /^(rip|ripinfo|ripspecifics|releaseinfo|specs|properties|mediainfo)$/i;
const RIP_FIELD_GROUPS = [
  ["container"],
  ["format", "videoformat", "codec", "video", "videocodec"],
  ["aformat", "audioformat", "audio", "audiocodec"],
  ["media", "source"],
];
const API_ERROR_REASONS: Record<string, string> = {
  "1": "未提供 API 身份验证信息",
  "2": "Torrent Pass 无效或账户已停用，请在站点设置中更新",
  "3": "当前账户无权使用 XML 搜索",
  "10": "至少需要一个搜索条件",
  "100": "请求过于频繁，请稍后再试",
  "101": "此搜索成本过高，请缩小范围或延长间隔",
  "250": "此搜索类型暂不可用",
};

/** 从 XML 节点的直接子节点或属性中按候选名（小写）提取文本值 */
function getXmlField(element: Element | null, names: readonly string[]): string {
  if (!element) return "";
  for (const child of Array.from(element.children)) {
    if (names.includes(child.localName.toLowerCase())) return child.textContent?.trim() ?? "";
  }
  for (const attribute of Array.from(element.attributes)) {
    if (names.includes(attribute.name.toLowerCase())) return attribute.value.trim();
  }
  return "";
}

function getXmlNumberField(element: Element | null, names: readonly string[]): number | undefined {
  const raw = getXmlField(element, names).replace(/,/g, "");
  const num = Number(raw);
  return raw && Number.isFinite(num) ? num : undefined;
}

/** 仅从当前种子节点及其直接规格容器提取媒体参数作为副标题，避免混入剧集介绍文本 */
function getRipSubtitle(torrent: Element): string {
  const containers = [torrent, ...Array.from(torrent.children).filter((c) => RIP_CONTAINER_RE.test(c.localName))];
  const parts = RIP_FIELD_GROUPS.map((names) => containers.map((c) => getXmlField(c, names)).find(Boolean) ?? "");
  const direct = parts.filter(Boolean);
  if (direct.length >= 3) return direct.join(" ");

  // 兼容合并格式（如 MKV/H.264/AC3/Web）或站方自定义子标签名
  const candidates = [
    getXmlField(torrent, ["rip", "ripinfo", "ripspecifics", "releaseformat", "format", "specs"]),
    ...containers.flatMap((c) =>
      Array.from(c.getElementsByTagName("*"))
        .filter((child) => !child.children.length)
        .map((child) => child.textContent?.trim() ?? ""),
    ),
  ];
  for (const candidate of candidates) {
    const segments = candidate.split("/").map((part) => part.trim());
    if (segments.length === 4 && segments.every((part, index) => knownRipValues[index].has(part))) {
      return segments.join(" ");
    }
  }
  const recognized = knownRipValues
    .map((choices, index) => parts[index] || candidates.find((c) => c && choices.has(c)) || "")
    .filter(Boolean);
  return (recognized.length >= 3 ? recognized : direct).join(" ");
}

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "tvvault",
  name: "TV-Vault",
  aka: ["TVV"],
  description: "TV-Vault is a private tracker for classic television shows (XML search API only).",
  tags: ["电视剧"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["https://tv-vault.me/"],

  userInputSettingMeta: [
    {
      name: "torrentPass",
      label: "Torrent Pass（必填）",
      hint: "用于 XML 搜索，需配合 Authkey 生成下载链接。从种子下载链接或 RSS 地址的 torrent_pass 参数获取，长期有效，请勿泄露。",
      required: true,
    },
    {
      name: "authkey",
      label: "Authkey（选填）",
      hint: "仅用于生成下载链接；留空不影响搜索，但不会输出下载链接（避免触发站内异常访问警告）。从种子下载链接或 RSS 地址的 authkey 参数获取，每周轮换，失效后更新即可，请勿泄露。",
      required: false,
    },
  ],

  category: [
    {
      name: "题材分类",
      key: "filter_cat",
      options: genres,
      cross: { mode: "appendQuote" },
    },
    ...ripFilters.map(({ key, name, options }) => ({
      name,
      key,
      options: options.map((option) =>
        typeof option === "string"
          ? { name: option || (key === "format" ? "(no video)" : "(no audio)"), value: option }
          : option,
      ),
    })),
  ],

  // 站点禁止抓取网页，仅保留 XML 搜索能力（不配置 userInfo / list / detail）
  search: {
    skipWhiteSpacePlaceholder: true,
  },
};

export default class TVVault extends PrivateSite {
  public override async getSearchResult(
    keywords?: string,
    searchEntry: ISearchEntryRequestConfig = {},
  ): Promise<ISearchResult> {
    if (!this.allowSearch || !keywords?.trim()) {
      return { status: EResultParseStatus.passParse, data: [] };
    }

    const torrentPass = this.userConfig.inputSetting?.torrentPass?.trim() ?? "";
    const authkey = this.userConfig.inputSetting?.authkey?.trim() ?? "";
    // 本方法整体覆盖基类实现，抛 NoUserInputError 不会被基类捕获，因此直接返回 noUserInput
    if (!torrentPass) {
      return {
        status: EResultParseStatus.noUserInput,
        statusMsg: "请先配置 TV-Vault Torrent Pass（搜索请求必须携带该参数）",
        data: [],
      };
    }

    const input = keywords.trim();
    const selected = searchEntry.requestConfig?.params ?? {};
    const imdbPrefix = /^(?:imdb|imdbid)[|=]/i.exec(input);
    const imdbId = imdbPrefix ? input.slice(imdbPrefix[0].length).trim() : "";
    const query = imdbPrefix ? (imdbId.startsWith("tt") ? imdbId : `tt${imdbId}`) : input;
    if ((imdbPrefix && !/^tt\d+$/i.test(query)) || (!imdbPrefix && query.length < 3)) {
      return {
        status: EResultParseStatus.passParse,
        statusMsg: "TV-Vault 搜索需要至少三个字符，IMDb 搜索需要 tt 开头的有效编号",
        data: [],
      };
    }

    const currentTime = Math.floor(Date.now() / 1000);
    const rateLimitResult = (last: number): ISearchResult => ({
      status: EResultParseStatus.passParse,
      statusMsg: `TV-Vault XML 搜索请在 ${Math.max(1, last + SEARCH_INTERVAL_SECONDS - currentTime)} 秒后重试`,
      data: [],
    });

    // 在首个 await 前同步占位，防止同一运行期内并发搜索绕过冷却
    if (lastSearchAt > 0 && currentTime < lastSearchAt + SEARCH_INTERVAL_SECONDS) {
      return rateLimitResult(lastSearchAt);
    }
    lastSearchAt = currentTime;

    try {
      const stored = await this.retrieveRuntimeSettings<number>("xmlSearchLastRequestAt");
      // 兼容早期以毫秒写入的缓存值，换算为秒且不跳过冷却
      const saved =
        typeof stored === "number" && Number.isFinite(stored) && stored > 0
          ? Math.floor(stored > 1e12 ? stored / 1000 : stored)
          : 0;
      if (saved > 0 && currentTime < saved + SEARCH_INTERVAL_SECONDS) {
        return rateLimitResult(saved);
      }
      // 发请求前先记录时间戳，失败请求同样计入间隔配额
      await this.storeRuntimeSettings("xmlSearchLastRequestAt", currentTime);

      const params: Record<string, string | number> = {
        query: "get",
        torrent_pass: torrentPass,
        enablegrouping: 1,
        [imdbPrefix ? "imdbid" : "searchstr"]: query,
      };
      const categorySelection = selected.filter_cat;
      if (categorySelection && typeof categorySelection === "object" && !Array.isArray(categorySelection)) {
        for (const [id, checked] of Object.entries(categorySelection)) {
          if (allowedGenreIds.has(Number(id)) && checked == 1) params[`filter_cat[${id}]`] = 1;
        }
      }
      for (const [key, checked] of Object.entries(selected)) {
        const match = /^filter_cat\[(\d+)\]$/.exec(key);
        if (match && allowedGenreIds.has(Number(match[1])) && checked == 1) params[key] = 1;
      }
      for (const [key, allowed] of ripFilterValues) {
        if (!Object.hasOwn(selected, key)) continue;
        const value = selected[key];
        if ((typeof value === "string" || typeof value === "number") && allowed.has(String(value))) {
          params[key] = value;
        }
      }

      const { data } = await this.request<string>({ url: "/xmlsearch.php", params, responseType: "text" }, false);
      // 认证失败时站点返回纯文本提示（"TVV Search Engine::XML Class ..."），仅匹配已知短语且不回显原文
      const raw = typeof data === "string" ? data : String(data ?? "");
      const authFailure = /Authorization missing/i.test(raw)
        ? "站点未收到 Torrent Pass，请在站点设置中补齐"
        : /Authorization token invalid or account disabled/i.test(raw)
          ? "Torrent Pass 被站点拒绝（无效或账户已停用），请在站点设置中更新"
          : "";
      if (authFailure) {
        return { status: EResultParseStatus.noUserInput, statusMsg: authFailure, data: [] };
      }

      const xml = createDocument(raw, "application/xml");
      const parsed = this.parseXmlSearch(xml, torrentPass, authkey);
      return { status: parsed.length ? EResultParseStatus.success : EResultParseStatus.noResults, data: parsed };
    } catch (error) {
      const code = (error instanceof Error ? error.message : "").match(/^TV-Vault XML search error (\d+)$/)?.[1];
      return {
        status: EResultParseStatus.parseError,
        statusMsg: code
          ? (API_ERROR_REASONS[code] ?? `TV-Vault API 错误 ${code}`)
          : "TV-Vault XML 搜索失败，请检查站点权限与返回格式",
        data: [],
      };
    }
  }

  private parseXmlSearch(xml: Document, torrentPass: string, authkey: string): ITorrent[] {
    const root = xml.documentElement;
    if (!root || root.localName.toLowerCase() !== "searchresults" || root.getElementsByTagName("parsererror").length) {
      throw new Error("Invalid TV-Vault XML response");
    }

    const elements = Array.from(root.getElementsByTagName("*"));
    const error = elements.find((element) => element.localName.toLowerCase() === "searcherror");
    if (error && error.getAttribute("value") !== "0") {
      // 错误信息不附带响应正文，避免意外泄露个人凭据
      throw new Error(`TV-Vault XML search error ${error.getAttribute("value") ?? "unknown"}`);
    }

    const siteHost = new URL(this.url).hostname;
    const torrents = elements.filter((element) => {
      if (["torrent", "release"].includes(element.localName.toLowerCase())) return true;
      try {
        return new URL(getXmlField(element, DETAIL_FIELDS)).searchParams.has("torrentid");
      } catch {
        return false;
      }
    });

    return torrents.flatMap((element): ITorrent[] => {
      let group: Element | null = element.parentElement;
      while (group && !["group", "show", "series", "torrentgroup"].includes(group.localName.toLowerCase())) {
        const groupLink = getXmlField(group, DETAIL_FIELDS);
        if (groupLink && /torrents\.php\?id=\d+(?:$|&amp;|&)/.test(groupLink) && !groupLink.includes("torrentid=")) {
          break;
        }
        group = group.parentElement;
      }

      let detailId = "";
      let groupId = getXmlField(group, ["id", "groupid", "showid"]);
      try {
        const parsed = new URL(getXmlField(element, DETAIL_FIELDS), this.url);
        // 拒绝非本站域名的链接，防止个人凭据外泄
        if (parsed.hostname !== siteHost) return [];
        detailId = parsed.searchParams.get("torrentid") ?? parsed.searchParams.get("id") ?? "";
        groupId ||= parsed.searchParams.get("id") ?? "";
      } catch {
        return [];
      }
      const id = getXmlField(element, ["torrentid"]) || detailId || getXmlField(element, ["id"]);
      if (!id || !/^\d+$/.test(id)) return [];

      const details = new URL("torrents.php", this.url);
      details.searchParams.set("id", groupId || id);
      if (groupId && groupId !== id) details.searchParams.set("torrentid", id);

      const groupTitle = getXmlField(group, ["name", "title", "groupname", "showname"]);
      const releaseTitle = getXmlField(element, ["name", "title", "description", "release", "releasename"]);
      const title = [groupTitle, groupTitle && releaseTitle.startsWith(groupTitle) ? "" : releaseTitle]
        .filter(Boolean)
        .join(" ");
      if (!title) return [];

      const rawSize = getXmlField(element, ["size", "bytes", "filesize", "sizebytes"]);
      const subTitle = getRipSubtitle(element);
      const size = /^\d+$/.test(rawSize) ? Number(rawSize) : parseSizeString(rawSize);
      const time = getXmlNumberField(element, [
        "timestamp",
        "addedtimestamp",
        "uploadedtimestamp",
        "time",
        "added",
        "date",
      ]);

      const torrent: ITorrent = {
        site: this.metadata.id,
        id,
        title,
        ...(subTitle ? { subTitle } : {}),
        url: details.toString(),
        category: "TV",
        ...(size > 0 ? { size } : {}),
        ...(time && time > 0 ? { time: time < 1e12 ? time * 1000 : time } : {}),
        seeders: getXmlNumberField(element, ["seeders", "seeds"]),
        leechers: getXmlNumberField(element, ["leechers", "leeches"]),
        completed: getXmlNumberField(element, ["snatches", "snatched", "grabs", "completed"]),
      };

      const imdb = getXmlField(group, ["imdbid", "imdb"]);
      if (imdb) torrent.ext_imdb = imdb;

      // XML 结果可能省略 <download>；下载链接必须同时带 authkey 与 torrent_pass，未填 authkey 时不输出
      if (authkey) {
        const providedDownload = getXmlField(element, ["download", "downloadurl"]);
        if (providedDownload) {
          try {
            const parsed = new URL(providedDownload, this.url);
            if (parsed.hostname === siteHost) {
              if (parsed.pathname.endsWith("/torrents.php") && parsed.searchParams.get("action") === "download") {
                if (!parsed.searchParams.get("authkey")) parsed.searchParams.set("authkey", authkey);
                if (torrentPass && !parsed.searchParams.get("torrent_pass")) {
                  parsed.searchParams.set("torrent_pass", torrentPass);
                }
              }
              torrent.link = parsed.toString();
            }
          } catch {
            // 忽略无效的下载地址
          }
        } else if (torrentPass) {
          const qs = new URLSearchParams({ action: "download", id, authkey, torrent_pass: torrentPass });
          torrent.link = `${new URL("torrents.php", this.url)}?${qs}`;
        }
      }
      return [torrent];
    });
  }
}

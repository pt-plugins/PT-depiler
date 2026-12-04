/**
 * PTHive（https://pthive.site/），NexusPHP（xiaomlove/nexusphp 1.9 系 + 自定义 TCloud 皮肤）。
 *
 * 2026-11-30 / 2026-12-04 由 #1756 作者提供登录后页面样本（torrents.php 音乐/视频筛选区、用户详情页、
 * 种子列表、顶部信息条、details.php、mybonus.php、做种 AJAX 表格、主页等级分布），本文件据此写成。
 *
 * 已核实：
 * - 音乐分类 cat410–cat417：专辑 / EP / 单曲 / 原声带 / 合集 / 现场 / 混音 / 其他；
 *   视频分类 cat420–cat427：MV / 现场 Live / 音乐会 / 演唱会 / 音乐节 / 纪录片 / 音乐剧 / 其他视频；
 *   视频区是另一个入口（`torrents.php?section=5`），与音乐区共用参数名但取值不同；
 * - 音乐筛选：medium1–10（CD … Unknown Media）、codec1–6（FLAC … DTS）、standard1–12（192 … Other）；
 *   视频筛选：medium11–17（Blu-ray … Encode）、codec7–12（H.264 … XviD）、standard13–17（480p … 2160p）、
 *   audiocodec8–16（AAC … LPCM）；两个区都有 scene / vanity 三选项；
 * - 种子列表为 `div.tc-glist` 内的 `div.tc-ver` 卡片（下载链接 `a.tc-ga-dl`，标题 `span.tc-gm-name`，
 *   副标题 `span.tc-gm-sd`，发布时间 `span.tc-gm-time span[title]`，促销 `span.tc-pro-*`）；
 *   列表按专辑分组、行内不展示分类（详情页「基本信息 → 类型」才有分类）；
 * - 用户详情页等级显示为 `span.tc-classimg`（样本：🐝 工蜂），蜂蜜 = 魔力值，做种积分沿用 NPHP 原版字段；
 * - 顶部信息条没有指向 `userdetails.php` 的链接，用户 ID 取自 `invite.php?id=`；
 * - 详情页下载链接为 `a.tc-d-dl[href*="download.php?id="]`，与 NPHP 默认回落选择器一致；
 * - 蜂蜜页「你当前每小时能获取 N 个蜂蜜」写在 `div[align="center"]` 里；
 * - 做种/发布 AJAX（getusertorrentlistajax.php）返回的表格沿用 NPHP 默认结构，实测做种数/做种量可解析；
 * - faq.php 的升降级阈值与 xiaomlove 默认等级表一致（50GB/1.05 … 3TB/4.55）；
 * - 主页「等级分布」给出完整 10 级蜂系等级：蜂卵 / 工蜂 / 采集蜂 / 护卫蜂 / 酿蜜蜂 / 侦察蜂 /
 *   蜂士官 / 蜂将军 / 蜂后 / 蜂巢守护者。
 */
import { type ISiteMetadata, ETorrentStatus } from "../types";
import {
  CategoryInclbookmarked,
  CategoryIncldead,
  CategorySpstate,
  SchemaMetadata,
  createUserBonusSelectorFn,
  xiaomloveDefaultUserLevelRequirements,
} from "../schemas/NexusPHP";

/**
 * 站点等级名（主页「等级分布」顺序）与 NPHP 默认等级的对应：
 * 蜂卵=Peasant、工蜂=User、采集蜂=Power User、护卫蜂=Elite User、酿蜜蜂=Crazy User、
 * 侦察蜂=Insane User、蜂士官=Veteran User、蜂将军=Extreme User、蜂后=Ultimate User、
 * 蜂巢守护者=Nexus Master。
 * rules.php 的 Guard Bee / Bee Sergeant / Bee General / Hive Keeper 分别是护卫蜂 / 蜂士官 /
 * 蜂将军 / 蜂巢守护者的英文写法（「封存不删 / 永久保留 / 退役待遇」的位置与 faq 一致）。
 */
const beeLevelNames: Record<string, { name: string; nameAka: string[] }> = {
  Peasant: { name: "蜂卵", nameAka: ["Peasant"] },
  User: { name: "工蜂", nameAka: ["User", "Worker Bee"] },
  "Power User": { name: "采集蜂", nameAka: ["Power User"] },
  "Elite User": { name: "护卫蜂", nameAka: ["Elite User", "Guard Bee"] },
  "Crazy User": { name: "酿蜜蜂", nameAka: ["Crazy User"] },
  "Insane User": { name: "侦察蜂", nameAka: ["Insane User"] },
  "Veteran User": { name: "蜂士官", nameAka: ["Veteran User", "Bee Sergeant"] },
  "Extreme User": { name: "蜂将军", nameAka: ["Extreme User", "Bee General"] },
  "Ultimate User": { name: "蜂后", nameAka: ["Ultimate User"] },
  "Nexus Master": { name: "蜂巢守护者", nameAka: ["Nexus Master", "Hive Keeper"] },
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  id: "pthive",
  name: "PT Hive",
  description:
    "PT Hive 是一个以音乐（专辑 / EP / 单曲 / 现场 / 原声带）与音乐演出视频为主的私有 PT 站（NexusPHP）。",
  tags: ["音乐", "影视"],
  timezoneOffset: "+0800",

  type: "private",
  schema: "NexusPHP",

  urls: ["https://pthive.site/"],

  // 音乐区与视频区是两个独立入口（视频区靠 section=5 切换），视频入口默认关闭，可到站点设置里开启
  searchEntry: {
    music: { name: "音乐", requestConfig: { url: "/torrents.php" } },
    video: { name: "视频", enabled: false, requestConfig: { url: "/torrents.php", params: { section: 5 } } },
  },

  category: [
    {
      name: "分类",
      key: "cat",
      notes: "视频分类（420–427）需要先在站点设置里启用「视频」搜索入口",
      options: [
        { name: "音乐·专辑", value: 410 },
        { name: "音乐·EP", value: 411 },
        { name: "音乐·单曲", value: 412 },
        { name: "音乐·原声带", value: 413 },
        { name: "音乐·合集", value: 414 },
        { name: "音乐·现场", value: 415 },
        { name: "音乐·混音", value: 416 },
        { name: "音乐·其他", value: 417 },
        { name: "视频·MV", value: 420 },
        { name: "视频·现场 Live", value: 421 },
        { name: "视频·音乐会", value: 422 },
        { name: "视频·音乐节", value: 423 },
        { name: "视频·纪录片", value: 424 },
        { name: "视频·音乐剧", value: 425 },
        { name: "视频·其他视频", value: 426 },
        { name: "视频·演唱会", value: 427 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "媒介 / 片源",
      key: "medium",
      options: [
        { name: "音乐·CD", value: 1 },
        { name: "音乐·DVD", value: 2 },
        { name: "音乐·Vinyl", value: 3 },
        { name: "音乐·Soundboard", value: 4 },
        { name: "音乐·SACD", value: 5 },
        { name: "音乐·Blu-ray", value: 6 },
        { name: "音乐·DAT", value: 7 },
        { name: "音乐·Cassette", value: 8 },
        { name: "音乐·WEB", value: 9 },
        { name: "音乐·Unknown Media", value: 10 },
        { name: "视频·Blu-ray", value: 11 },
        { name: "视频·Remux", value: 12 },
        { name: "视频·WEB-DL", value: 13 },
        { name: "视频·WEBRip", value: 14 },
        { name: "视频·HDTV", value: 15 },
        { name: "视频·DVD", value: 16 },
        { name: "视频·Encode", value: 17 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "编码",
      key: "codec",
      options: [
        { name: "音乐·FLAC", value: 1 },
        { name: "音乐·DSD", value: 2 },
        { name: "音乐·MP3", value: 3 },
        { name: "音乐·AAC", value: 4 },
        { name: "音乐·AC3", value: 5 },
        { name: "音乐·DTS", value: 6 },
        { name: "视频·H.264", value: 7 },
        { name: "视频·H.265", value: 8 },
        { name: "视频·AV1", value: 9 },
        { name: "视频·VC-1", value: 10 },
        { name: "视频·MPEG-2", value: 11 },
        { name: "视频·XviD", value: 12 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "标准 / 分辨率",
      key: "standard",
      options: [
        { name: "音乐·192", value: 1 },
        { name: "音乐·APS (VBR)", value: 2 },
        { name: "音乐·V2 (VBR)", value: 3 },
        { name: "音乐·V1 (VBR)", value: 4 },
        { name: "音乐·256", value: 5 },
        { name: "音乐·APX (VBR)", value: 6 },
        { name: "音乐·V0 (VBR)", value: 7 },
        { name: "音乐·q8.x (VBR)", value: 8 },
        { name: "音乐·320", value: 9 },
        { name: "音乐·Lossless", value: 10 },
        { name: "音乐·24bit Lossless", value: 11 },
        { name: "音乐·Other", value: 12 },
        { name: "视频·480p", value: 13 },
        { name: "视频·720p", value: 14 },
        { name: "视频·1080i", value: 15 },
        { name: "视频·1080p", value: 16 },
        { name: "视频·2160p", value: 17 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "音轨（视频）",
      key: "audiocodec",
      options: [
        { name: "AAC", value: 8 },
        { name: "AC3", value: 9 },
        { name: "E-AC3", value: 10 },
        { name: "DTS", value: 11 },
        { name: "DTS-HD MA", value: 12 },
        { name: "TrueHD", value: 13 },
        { name: "Atmos", value: 14 },
        { name: "FLAC", value: 15 },
        { name: "LPCM", value: 16 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "Scene 发布",
      key: "scene",
      options: [
        { name: "全部", value: 0 },
        { name: "仅 Scene", value: 1 },
        { name: "排除 Scene", value: 2 },
      ],
    },
    {
      name: "Vanity House",
      key: "vanity",
      options: [
        { name: "全部", value: 0 },
        { name: "仅 Vanity House", value: 1 },
        { name: "排除 Vanity House", value: 2 },
      ],
    },
    CategoryIncldead,
    CategorySpstate,
    CategoryInclbookmarked,
  ],

  search: {
    ...SchemaMetadata.search,
    selectors: {
      ...SchemaMetadata.search!.selectors,
      // 列表是专辑分组 + 版本卡片，没有 table.torrents，必须显式给出 rows
      rows: { selector: "div.tc-glist div.tc-ver" },

      link: { selector: "a.tc-ga-dl", attr: "href" },
      url: {
        selector: "a.tc-ga-dl",
        attr: "href",
        filters: [
          { name: "querystring", args: ["id"] },
          { name: "prepend", args: ["/details.php?id="] },
        ],
      },
      id: {
        selector: "a.tc-ga-dl",
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },

      title: { selector: "span.tc-gm-name" },
      subTitle: { selector: "span.tc-gm-sd" },
      time: { selector: "span.tc-gm-time span[title]", attr: "title" },
      author: { selector: "span.tc-gm-up a" },
      comments: {
        selector: "a.tc-gm-cmt",
        filters: [(query: string) => parseInt(query) || 0],
      },

      size: { selector: "div.tc-v-size" },
      seeders: { selector: "div.tc-v-num.is-seed" },
      leechers: { selector: "div.tc-v-num.is-leech" },
      completed: { selector: "div.tc-v-num.is-done" },

      // 行内状态徽标形如 title="seeding 100%" / title="leeching 42%"
      status: {
        selector: "span.tc-v-check",
        text: ETorrentStatus.unknown,
        elementProcess: (element: HTMLElement) => {
          const state = (element.getAttribute("title") || "").toLowerCase();
          if (state.includes("seeding")) return ETorrentStatus.seeding;
          if (state.includes("leeching")) return ETorrentStatus.downloading;
          return ETorrentStatus.unknown;
        },
      },
      progress: {
        selector: "span.tc-v-check",
        text: 0,
        elementProcess: (element: HTMLElement) => {
          const match = (element.getAttribute("title") || "").match(/(\d+(?:\.\d+)?)\s*%/);
          return match ? parseFloat(match[1]) : 0;
        },
      },

      // 列表按专辑分组、行内不展示站内分类（专辑/EP/单曲…），这里不再取行内元素
      category: { selector: "span.tc-cat", text: "Other" },

      tags: [
        { name: "H&R", selector: "span.tc-pro-pro_hitandrun", color: "black" },
        { name: "Free", selector: "span.tc-pro-pro_free, span.tc-pro-pro_freeleech", color: "blue" },
        { name: "2xFree", selector: "span.tc-pro-pro_free2up", color: "green" },
        { name: "2xUp", selector: "span.tc-pro-pro_2up", color: "lime" },
        { name: "2x50%", selector: "span.tc-pro-pro_50pctdown2up", color: "light-green" },
        { name: "30%", selector: "span.tc-pro-pro_30pctdown", color: "indigo" },
        { name: "50%", selector: "span.tc-pro-pro_50pctdown", color: "deep-orange-darken-1" },
        { name: "Hot", selector: "span.tc-gpick-hot", color: "yellow-lighten-1" },
      ],
    },
  },

  detail: {
    ...SchemaMetadata.detail,
    selectors: {
      ...SchemaMetadata.detail!.selectors,
      // 下载链接为 a.tc-d-dl[href*="download.php?id="]，NPHP 默认回落选择器已能覆盖，此处不覆写
    },
  },

  userInfo: {
    ...SchemaMetadata.userInfo!,
    selectors: {
      ...SchemaMetadata.userInfo!.selectors,

      // 顶部信息条没有 userdetails 链接，ID 取自邀请链接
      id: {
        selector: [
          "#info_block a[href*='invite.php'][href*='id=']",
          "#info_block a[href*='userdetails.php'][href*='id=']",
        ],
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      name: { selector: ["h1 span.nowrap b", "#info_block .tc-uname"] },

      // 等级显示为 span.tc-classimg，样本为「🐝 工蜂」，去掉表情与空白
      levelName: {
        selector: ["td.rowhead:contains('等级') + td .tc-classimg", "td.rowhead:contains('等级') + td"],
        filters: [(query: string) => query.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, "").trim()],
      },

      // 站点把魔力值称作蜂蜜
      bonus: createUserBonusSelectorFn(["蜂蜜"]),

      // 蜂蜜页：<div align="center">你当前每小时能获取2.327个蜂蜜 (A = 1.5)</div>
      bonusPerHour: {
        selector: ["div[align='center']:contains('每小时能获取')", "div:contains('你当前每小时能获取'):last"],
        filters: [{ name: "parseNumber" }],
      },
    },
  },

  levelRequirements: xiaomloveDefaultUserLevelRequirements.map((level) => {
    const beeLevel = beeLevelNames[level.name];
    return beeLevel ? { ...level, ...beeLevel } : level;
  }),
};

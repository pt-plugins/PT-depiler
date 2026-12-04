/**
 * PTHive（https://pthive.site/），NexusPHP（xiaomlove/nexusphp 1.9 系 + 自定义 TCloud 皮肤）。
 *
 * 2026-11-30 / 2026-12-04 由 #1756 作者提供登录后页面样本（torrents.php 筛选区 / 用户详情页 / 种子列表 /
 * 顶部信息条 / details.php / mybonus.php / 做种 AJAX 表格），本文件的选择器据此写成。
 *
 * 已核实：
 * - 分类 cat410–cat417：专辑 / EP / 单曲 / 原声带 / 合集 / 现场 / 混音 / 其他，参数形如 `cat410=1`；
 *   种子列表按专辑分组、行内不展示分类（详情页「基本信息」里的「类型」才是分类）；
 * - 音乐专用筛选：medium1–10（CD/DVD/Vinyl/Soundboard/SACD/Blu-ray/DAT/Cassette/WEB/Unknown Media）、
 *   codec1–6（FLAC/DSD/MP3/AAC/AC3/DTS）、standard1–12（192 … 24bit Lossless/Other），外加 scene、vanity 三选项；
 * - 种子列表为 `div.tc-glist` 内的 `div.tc-ver` 卡片（下载链接 `a.tc-ga-dl`，标题 `span.tc-gm-name`，
 *   副标题 `span.tc-gm-sd`，发布时间 `span.tc-gm-time span[title]`，促销 `span.tc-pro-*`）；
 * - 用户详情页等级显示为 `span.tc-classimg`（样本：🐝 工蜂），蜂蜜 = 魔力值，做种积分沿用 NPHP 原版字段；
 * - 顶部信息条没有指向 `userdetails.php` 的链接，用户 ID 取自 `invite.php?id=`；
 * - 详情页下载链接为 `a.tc-d-dl[href*="download.php?id="]`，与 NPHP 默认回落选择器一致；
 * - 蜂蜜页「你当前每小时能获取 N 个蜂蜜」写在 `div[align="center"]` 里；
 * - 做种/发布 AJAX（getusertorrentlistajax.php）返回的表格沿用 NPHP 默认结构，实测做种数/做种量可解析；
 * - faq.php 的升降级阈值与 xiaomlove 默认等级表一致（50GB/1.05 … 3TB/4.55）。
 *
 * 仍待核实：
 * - 站内完整的蜂系等级名（目前只确认「工蜂」，其余沿用 NPHP 原版名并登记蜂系别名）；
 * - 视频区（torrents.php?section=5）的分类与筛选参数。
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
 * rules.php 用蜂系称呼指代等级：
 * - 工蜂（Worker Bee）：用户详情页实测显示名，对应 NPHP 默认的 User；
 * - Guard Bee / Bee Sergeant / Bee General / Hive Keeper：rules 原文出现，
 *   按「封存不删 / 永久保留 / 退役待遇」的位置对应 Elite User / Veteran User / Ultimate User / Nexus Master。
 */
const beeLevelNames: Record<string, { name: string; nameAka: string[] }> = {
  User: { name: "工蜂", nameAka: ["User", "Worker Bee"] },
  "Elite User": { name: "Elite User", nameAka: ["Guard Bee"] },
  "Veteran User": { name: "Veteran User", nameAka: ["Bee Sergeant"] },
  "Ultimate User": { name: "Ultimate User", nameAka: ["Bee General"] },
  "Nexus Master": { name: "Nexus Master", nameAka: ["Hive Keeper"] },
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  id: "pthive",
  name: "PT Hive",
  description: "PT Hive 是一个以音乐（专辑 / EP / 单曲 / 现场 / 原声带）为主的私有 PT 站（NexusPHP）。",
  tags: ["音乐"],
  timezoneOffset: "+0800",

  type: "private",
  schema: "NexusPHP",

  urls: ["https://pthive.site/"],

  category: [
    {
      name: "分类",
      key: "cat",
      options: [
        { name: "专辑", value: 410 },
        { name: "EP", value: 411 },
        { name: "单曲", value: 412 },
        { name: "原声带", value: 413 },
        { name: "合集", value: 414 },
        { name: "现场", value: 415 },
        { name: "混音", value: 416 },
        { name: "其他", value: 417 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "媒介",
      key: "medium",
      options: [
        { name: "CD", value: 1 },
        { name: "DVD", value: 2 },
        { name: "Vinyl", value: 3 },
        { name: "Soundboard", value: 4 },
        { name: "SACD", value: 5 },
        { name: "Blu-ray", value: 6 },
        { name: "DAT", value: 7 },
        { name: "Cassette", value: 8 },
        { name: "WEB", value: 9 },
        { name: "Unknown Media", value: 10 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "编码",
      key: "codec",
      options: [
        { name: "FLAC", value: 1 },
        { name: "DSD", value: 2 },
        { name: "MP3", value: 3 },
        { name: "AAC", value: 4 },
        { name: "AC3", value: 5 },
        { name: "DTS", value: 6 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "标准",
      key: "standard",
      options: [
        { name: "192", value: 1 },
        { name: "APS (VBR)", value: 2 },
        { name: "V2 (VBR)", value: 3 },
        { name: "V1 (VBR)", value: 4 },
        { name: "256", value: 5 },
        { name: "APX (VBR)", value: 6 },
        { name: "V0 (VBR)", value: 7 },
        { name: "q8.x (VBR)", value: 8 },
        { name: "320", value: 9 },
        { name: "Lossless", value: 10 },
        { name: "24bit Lossless", value: 11 },
        { name: "Other", value: 12 },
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

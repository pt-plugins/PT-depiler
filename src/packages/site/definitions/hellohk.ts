/**
 * @Issue https://github.com/pt-plugins/PT-depiler/issues/1807
 * @Issue https://github.com/pt-plugins/PT-depiler/issues/1912
 *
 * 开着玩PT（NexusPHP / xiaomlove 分支）。2026-12-11 用 issue 提供的测试账号实测（id 10175，站内等级实际是
 * 「维护开发员 / Sysop」，不是 issue 里写的 user；等级名到 levelId 的映射因此按默认表 + nameAka 命中 204）：
 * - `pt.hellohk.me` 与 `pt.ibukifuko.tech` 两个域名解析到同一站点（favicon 字节完全一致）；
 *   站内 `#info_block`、详情页「种子链接」等绝对地址用 hellohk.me，页脚、求助区 shoutbox 与 FAQ 里的联系方式
 *   仍写死 ibukifuko.tech。故以 hellohk.me 作为默认地址，ibukifuko.tech 作为备用地址（两个都能登录）。
 * - 2027-01-01 issue #1912：因域名到期，主域名更换为 `pt.599780.xyz`，要求将 `.me` / `.tech` 下线。
 *   实测 `https://pt.599780.xyz/` 返回 200 并跳转 `/login.php`，页面标题「开着玩PT :: 登录 - Powered by NexusPHP」，
 *   `<meta name="generator" content="NexusPHP" />`，确为同一站点；旧域 `pt.hellohk.me` / `pt.ibukifuko.tech`
 *   仍 302 到各自 `/login.php`，按要求移入 legacyUrls。
 * - 首页 / torrents.php / details.php / userdetails.php / mybonus.php 均为标准 NPHP 结构
 *   （`table.torrents` + `table.torrentname` + `td.rowhead` 资料表），SchemaMetadata 的默认选择器可直接命中，
 *   因此这里只声明站点差异项，不覆写 search / detail / userInfo 选择器。
 * - 分类只有一级（401 电影 … 406 音乐、410 其他）；媒介/编码/分辨率/制作组走 `?medium1=1` 这类 checkbox 形式，
 *   故用 `cross: { mode: "append" }`；标签只能单选（`?tag_id=9`，实测 `?tag_id9=1` 不生效），故 `cross: false`。
 * - 9KG 是种子标签（tag_id=9），不是独立分区：`/special.php` 返回 404，「9 公斤怎么进？」只是权限/玩法的站内讨论，
 *   所以把 9KG 放进「标签」搜索项，而不是单独声明 searchEntry。
 * - 升级条件取自站内 FAQ「提升和降级又是怎样被执行的呢？」（注册周数 + 下载量 + 分享率）。站点「站点设定 → 账号设定」
 *   里 `2..9_min_seed_points` 全部为 0（xiaomlove 默认是 40000/80000/150000/… 的做种积分门槛），即 `seed_points`
 *   门槛已被站点取消，与 FAQ 一致；故使用 `defaultUserLevelRequirements`（默认表去掉 seedingBonus 阈值）。
 * - 站点用的是 NexusPHP 自带 favicon（站内 `favicon.ico` 就是蓝色的 N 标，与 `_default_nexusphp.png` 同一张图），
 *   不再单独放一份 `public/icons/site/hellohk.*`，直接声明复用。
 */
import type { ISiteMetadata } from "../types";
import {
  CategoryInclbookmarked,
  CategoryIncldead,
  CategorySpstate,
  defaultUserLevelRequirements,
  SchemaMetadata,
} from "../schemas/NexusPHP.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "zh-CN",

  id: "hellohk",
  name: "开着玩PT",
  aka: ["开着玩", "KZWPT"],
  description: "中文综合PT站；除 9KG 分区（站内 tag）外不启用 H&R，9KG 种子需在下载完成后 25 小时内保种 24 小时",
  tags: ["中文", "综合"],
  timezoneOffset: "+0800",
  favicon: "./_default_nexusphp.png",

  collaborator: ["Herissmon-dev"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://pt.599780.xyz/"],
  legacyUrls: ["https://pt.hellohk.me/", "https://pt.ibukifuko.tech/"],

  category: [
    {
      name: "分类",
      key: "cat",
      options: [
        { name: "电影", value: 401 },
        { name: "电视剧", value: 402 },
        { name: "综艺", value: 403 },
        { name: "纪录片", value: 404 },
        { name: "动漫", value: 405 },
        { name: "音乐", value: 406 },
        { name: "其他", value: 410 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "媒介",
      key: "medium",
      options: [
        { name: "Blu-ray", value: 1 },
        { name: "HD DVD", value: 2 },
        { name: "Remux", value: 3 },
        { name: "MiniBD", value: 4 },
        { name: "HDTV", value: 5 },
        { name: "DVDR", value: 6 },
        { name: "Encode", value: 7 },
        { name: "CD", value: 8 },
        { name: "Track", value: 9 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "编码",
      key: "codec",
      options: [
        { name: "H.264", value: 1 },
        { name: "VC-1", value: 2 },
        { name: "Xvid", value: 3 },
        { name: "MPEG-2", value: 4 },
        { name: "Other", value: 5 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "分辨率",
      key: "standard",
      options: [
        { name: "1080p", value: 1 },
        { name: "1080i", value: 2 },
        { name: "720p", value: 3 },
        { name: "SD", value: 4 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "制作组",
      key: "team",
      options: [
        { name: "HDS", value: 1 },
        { name: "CHD", value: 2 },
        { name: "MySiLU", value: 3 },
        { name: "WiKi", value: 4 },
        { name: "Other", value: 5 },
      ],
      cross: { mode: "append" },
    },
    {
      name: "标签",
      key: "tag_id",
      options: [
        { name: "禁转", value: 1 },
        { name: "首发", value: 2 },
        { name: "官方", value: 3 },
        { name: "DIY", value: 4 },
        { name: "国语", value: 5 },
        { name: "中字", value: 6 },
        { name: "HDR", value: 7 },
        { name: "9KG", value: 9 },
      ],
      cross: false,
    },
    CategoryIncldead,
    CategorySpstate,
    CategoryInclbookmarked,
  ],

  levelRequirements: [...defaultUserLevelRequirements],
};

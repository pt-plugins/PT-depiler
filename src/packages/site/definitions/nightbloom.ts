/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/nightbloom-api.yml
 * @YataDefinitions https://github.com/Yata-Dash/Yata-Dash/blob/main/defs/trackers/nightbloom.json
 *
 * 引擎判定（2026-12-11）：Jackett 定义尾注为 `# json based on UNIT3D 9.2.0 (custom)`，
 * 且 search 走 Unit3D 官方 `/api/torrents/filter`（`rows = data[].attributes`、
 * 需要 `Authorization: Bearer <apikey>`），故按 Unit3D 承载。
 * 我方搜索沿用 Unit3D 默认的 HTML 列表页（与 datascene 等同版本站点一致）；
 * 站点对游客只暴露登录页，列表页选择器未做实测。
 *
 * 分类 id 取自 Jackett 的 categorymappings：
 * 1 Movies / 2 TV / 3 Music / 4 Games / 5 Software / 6 Anime。
 */
import { type ISiteMetadata } from "../types";
import { SchemaMetadata } from "../schemas/Unit3D.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "nightbloom",
  name: "NightBloom",
  aka: ["NB"],
  description: "NightBloom is a Private Torrent Tracker for MOVIES / TV / GENERAL",
  tags: ["影视", "综合"],

  type: "private",
  schema: "Unit3D",

  urls: ["https://nightbloom.cx/"],

  category: [
    {
      name: "分类",
      key: "categoryIds",
      options: [
        { name: "Movies", value: 1 },
        { name: "TV", value: 2 },
        { name: "Music", value: 3 },
        { name: "Games", value: 4 },
        { name: "Software", value: 5 },
        { name: "Anime", value: 6 },
      ],
      cross: { mode: "brackets", key: "categoryIds" },
    },
  ],

  /**
   * 等级阶梯取自 Yata-Dash（2026-12-11）。
   *
   * ⚠️ 本站有「上传量」与「做种量」两条**并行**阶梯（Seedling/Cutting、Bud/Rootling、
   * Sapling/Shoot、Bloom/Sapwood、Moonflower/Tender、Night Queen/Seedkeeper、
   * Crown/Curator、Evergreen/Grandee），而 levelRequirements 是单一线性序列，
   * 同时编码两条会把「下一等级」算错，故这里只编码上传分支；做种分支不编码。
   */
  levelRequirements: [
    {
      id: 0,
      name: "Wilted",
      privilege: "分享率低于 0.40 时的降级状态：禁止下载、上传与发送邀请，直到分享率恢复后的下一次每日检查",
    },
    { id: 1, name: "Sprout", ratio: 0.4 },
    { id: 2, name: "Seedling", interval: "P14D", uploaded: "250 GiB", ratio: 0.4 },
    { id: 3, name: "Bud", interval: "P30D", uploaded: "1 TiB", ratio: 0.4 },
    { id: 4, name: "Sapling", interval: "P60D", uploaded: "2 TiB", ratio: 0.4 },
    { id: 5, name: "Bloom", interval: "P60D", uploaded: "5 TiB", ratio: 0.4 },
    { id: 6, name: "Moonflower", interval: "P90D", uploaded: "20 TiB", ratio: 0.4 },
    { id: 7, name: "Night Queen", interval: "P180D", uploaded: "50 TiB", ratio: 0.4 },
    { id: 8, name: "Crown", interval: "P1Y", uploaded: "75 TiB", ratio: 0.4 },
    { id: 9, name: "Evergreen", interval: "P1Y", uploaded: "100 TiB", ratio: 0.4 },
    { id: 10, name: "Monarch", interval: "P2Y", uploaded: "150 TiB", ratio: 0.4 },
    // staff / 特殊组：无晋升级要求
    { id: 200, name: "Greenhouse", groupType: "manager", privilege: "站点自有压制组成员，由 staff 授予" },
    { id: 201, name: "Gardener", groupType: "manager", privilege: "被信任可以带来资源的成员，由 staff 授予" },
    { id: 202, name: "Grove Keeper", groupType: "manager", privilege: "长期成员，由 staff 担保" },
    { id: 203, name: "Botanist", groupType: "manager", privilege: "Staff：发布详情维护" },
    { id: 204, name: "Groundskeeper", groupType: "manager", privilege: "Staff：发布维护" },
    { id: 205, name: "Warden", groupType: "manager", privilege: "Staff：发布审核、举报与内容管理" },
    { id: 206, name: "Head Gardener", groupType: "manager", privilege: "Staff：站点设置" },
    { id: 207, name: "Moonkeeper", groupType: "manager", privilege: "Sysop" },
    { id: 208, name: "Firefly", groupType: "manager", privilege: "站点机器人账号" },
  ],
};

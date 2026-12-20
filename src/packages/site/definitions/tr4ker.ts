/**
 * @JackettIssue https://github.com/Jackett/Jackett/issues/16880
 * @JackettRemoval https://github.com/Jackett/Jackett/commit/9ab71e751a7d99b79a234808f01f45f7b36551f6
 *
 * TR4KER —— 法国半私有综合 Torrent 站（MOVIES / TV / GENERAL / PC / XXX / BOOKS）。
 * 原来对外提供 torznab XML 接口（`/api/torznab/all`，`apikey` + `t`/`q`/`cat`/`limit`）。
 *
 * 站点已关闭：Jackett issue #16880 自 2026-11-29 起回报 Cloudflare 522 与站点关闭公告；
 * Jackett 于 2026-12-19 移除 tr4ker.yml（commit 9ab71e75，resolves #16880）。
 * 2026-12-20 复核：`https://tr4ker.net/` 直连与本地代理均连接失败（curl 000），
 * DoH（dns.google / cloudflare-dns.com）返回 SERVFAIL、无 A 记录 → 标记 isDead。
 *
 * 我方监控站（https://pt-plugins.github.io/monitor/site/tr4ker ，2026-12-20 读取）记录：
 *   - 最新检查 2026-12-19 20:52:48 UTC → DOWN（延迟 —）；24h / 7d 在线率 0% / 0%，30d 42.03%
 *   - 最长连续离线 16 天（2026-12-04 → 12-19）；有停机天数 19（整日 DOWN 17 天 + 部分 2 天）
 *   - 近 50 条检查中自 2026-12-01 11:28 UTC 起均为 DOWN；最近一次 UP 为 2026-11-30 09:26 UTC（262ms）
 *   - SSL 证书不可用（EAI_AGAIN，2026-12-19 检查）；域名注册有效至 2027-04-13（Namecheap，2026-12-16 检查）
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "fr-FR",

  id: "tr4ker",
  name: "TR4KER",
  description: "TR4KER is a FRENCH Semi-Private Torrent Tracker for MOVIES / TV / GENERAL",
  tags: ["影视", "综合"],

  type: "public",

  urls: ["https://tr4ker.net/"],

  isDead: true,
};

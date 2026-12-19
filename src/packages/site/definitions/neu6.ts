/**
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/bt.neu6.edu.cn/config.json
 */
import type { ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "neu6",
  name: "六维空间",
  description: "东北大学ipv6资源分享平台",

  tags: ["教育网", "综合"],
  collaborator: ["xfl03", "Rhilip"],

  type: "private", // 站点类型，据实修改即可
  schema: "NexusPHP", // 站点模版，据实修改即可

  urls: ["http://bt.neu6.edu.cn/"],

  isDead: true,
};

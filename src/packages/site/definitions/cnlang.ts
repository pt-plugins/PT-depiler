/**
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/cnlang.org/config.json
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "cnlang",
  name: "国语视界",
  description: "国语视界音轨组，特效字幕组官方首发论坛，国语音轨和特效字幕的分享基地，蓝光DIY和4K电影爱好者的乐园。",
  tags: ["特效字幕", "国语音轨"],
  collaborator: ["fzlins"],

  type: "private",
  schema: "Discuz",

  urls: ["https://cnlang.org/"],

  // refs: https://github.com/pt-plugins/PT-Plugin-Plus/commit/1aa73d0f9b0afb4511c1be7810d7dafc4268cd4d
  isDead: true,
};

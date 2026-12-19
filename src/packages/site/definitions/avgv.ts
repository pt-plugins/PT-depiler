/**
 * @JackettIssue https://github.com/Jackett/Jackett/issues/12903
 */
import { type ISiteMetadata } from "../types";

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "zh-CN",
  id: "avgv",
  name: "爱薇网",
  aka: ["AVGV"],
  description: "新加坡华人PT站，很有特色。",
  collaborator: ["xiazhou8", "匿名网友"],
  tags: ["成人", "AV", "GAY", "LES"],

  type: "private",
  schema: "NexusPHP",

  urls: ["uggcf://niti.pp/"],

  // refs: https://github.com/pt-plugins/PT-Plugin-Plus/commit/1366757f3f42c0c3afb31fe67a6ace722a8a2663
  isDead: true,
};

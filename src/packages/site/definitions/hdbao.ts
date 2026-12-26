/**
 * @JackettIssue https://github.com/Jackett/Jackett/issues/15893
 * @JackettRemoval https://github.com/Jackett/Jackett/commit/921700961d3ee97a03550042a6da735c66acea8b
 * @JackettRemoval https://github.com/Jackett/Jackett/commit/97c5f087cd722d0125c3296687002abbdd145018
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/hdbao.json
 *
 * HDBao —— 中文私有综合 PT 站（NexusPHP，MOVIES / TV / MUSIC / SPORTS）。
 *
 * 站点已关闭：Jackett 于 2026-12-26 移除 hdbao.yml（commit 92170096）与 hdbao-api.yml
 * （commit 97c5f087，均关联 issue #15893）；savept.icu 2026-12-26 标注病危；
 * 2026-12-26 经用户确认按停运处理，保留等级要求，其余配置改为注释。
 */
import { type ISiteMetadata } from "../types";
// import { CategoryInclbookmarked, CategoryIncldead, CategorySpstate, SchemaMetadata } from "../schemas/NexusPHP";

export const siteMetadata: ISiteMetadata = {
  // ...SchemaMetadata,
  version: 1,
  lang: "zh-CN",
  id: "hdbao",
  name: "HDBao",
  tags: ["影视", "音乐", "体育"],
  collaborator: ["koal"],
  type: "private",
  schema: "NexusPHP",

  urls: ["https://hdbao.cc/"],

  isDead: true,

  /*
  category: [
    {
      name: "分类",
      key: "cat",
      options: [
        { name: "Sports/赛事", value: 407 },
        { name: "Movies/电影", value: 401 },
        { name: "TV Series/电视剧", value: 402 },
        { name: "Documentaries/纪录片", value: 404 },
        { name: "TV Shows/综艺", value: 403 },
        { name: "Misc/音乐", value: 409 },
        { name: "Concert/演唱会", value: 408 },
        { name: "Music Videos/音乐MV", value: 406 },
        { name: "Animations/动漫&动画", value: 405 },
        { name: "Tutorial/教程", value: 410 },
        { name: "Others/其他", value: 411 },
      ],
      cross: { mode: "append" },
    },
    CategoryIncldead,
    CategorySpstate,
    CategoryInclbookmarked,
  ],
  */

  levelRequirements: [
    {
      id: 0,
      name: "User",
      privilege: "",
    },
    {
      id: 1,
      name: "Power User",
      interval: "P4W",
      downloaded: "50GB",
      ratio: 1.05,
      privilege:
        '得到一个邀请名额；可以直接发布种子；可以查看NFO文档；可以查看用户列表；可以请求续种； 可以发送邀请； 可以查看排行榜；可以查看其它用户的种子历史(如果用户隐私等级未设置为"强")； 可以删除自己上传的字幕。',
    },
    {
      id: 2,
      name: "Elite User",
      interval: "P8W",
      downloaded: "120GB",
      ratio: 1.55,
      privilege: "Elite User及以上用户封存账号后不会被删除。",
    },
    {
      id: 3,
      name: "Crazy User",
      interval: "P15W",
      downloaded: "300GB",
      ratio: 2.05,
      privilege: "得到两个邀请名额；可以在做种/下载/发布的时候选择匿名模式。",
    },
    {
      id: 4,
      name: "Insane User",
      interval: "P25W",
      downloaded: "500GB",
      ratio: 2.55,
      privilege: "可以查看普通日志。",
    },
    {
      id: 5,
      name: "Veteran User",
      interval: "P40W",
      downloaded: "750GB",
      ratio: 3.05,
      isKept: true,
      privilege: "得到三个邀请名额；可以查看其它用户的评论、帖子历史。Veteran User及以上用户会永远保留账号。",
    },
    {
      id: 6,
      name: "Extreme User",
      interval: "P60W",
      downloaded: "1TB",
      ratio: 3.55,
      isKept: true,
      privilege: "可以更新过期的外部信息；可以查看Extreme User论坛。",
    },
    {
      id: 7,
      name: "Ultimate User",
      interval: "P80W",
      downloaded: "1.5TB",
      ratio: 4.05,
      isKept: true,
      privilege: "得到五个邀请名额。",
    },
    {
      id: 8,
      name: "Nexus Master",
      interval: "P100W",
      downloaded: "3TB",
      ratio: 4.55,
      isKept: true,
      privilege: "得到十个邀请名额。",
    },
  ],
};

/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/hdtime.yml
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/hdtime.org/config.json
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/hd_time.json
 */
import { type ISiteMetadata } from "../types";
import { SchemaMetadata } from "../schemas/NexusPHP.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "zh-CN",

  id: "hdtime",
  name: "HDTime",
  aka: ["时间", "时光"],
  description: "HDTime, time to forever!",
  tags: ["影视", "综合"],

  type: "private",
  schema: "NexusPHP",

  urls: ["https://hdtime.org/"],

  category: [
    {
      name: "类别",
      key: "cat",
      options: [
        { value: 401, name: "电影" },
        { value: 424, name: "Blu-Ray原盘" },
        { value: 402, name: "剧集" },
        { value: 403, name: "综艺" },
        { value: 405, name: "动漫" },
        { value: 414, name: "软件" },
        { value: 407, name: "体育" },
        { value: 404, name: "纪录片" },
        { value: 406, name: "MV" },
        { value: 408, name: "音乐" },
        { value: 410, name: "游戏" },
        { value: 411, name: "文档" },
        { value: 409, name: "其他" },
      ],
      cross: { mode: "append" },
    },
  ],

  userInfo: {
    ...SchemaMetadata.userInfo,
    /**
     * HDTime 的 /index.php 会被 Cloudflare 拦截，返回「系统维护中」页面，导致默认流程拿不到用户 id。
     * 这里把默认流程第一步（获取 id）换成 /messages.php：它同样带 #info_block（内含当前用户的
     * userdetails.php?id=xxx 链接，`baseUserIdSelector` 可直接取出 id），且不像无 id 的
     * /userdetails.php 那样会在站点系统日志里留下访问记录。其余步骤保持不变。
     * refs: https://github.com/pt-plugins/PT-depiler/issues/1701
     */
    process: (SchemaMetadata.userInfo.process ?? []).map((step, index) =>
      index === 0 ? { ...step, requestConfig: { ...step.requestConfig, url: "/messages.php" } } : step,
    ),
  },

  levelRequirements: [
    {
      id: 1,
      name: "User",
      nameAka: ["未烧"],
      privilege: `新用户的默认级别。`,
    },
    {
      id: 2,
      name: "Power User",
      nameAka: ["感冒"],
      interval: "P4W",
      downloaded: "50GB",
      ratio: 1.05,
      seedingBonus: 40000,
      privilege:
        "得到一个邀请名额；可以直接发布种子；可以查看NFO文档；可以查看用户列表；可以请求续种； 可以发送邀请；" +
        ' 可以查看排行榜；可以查看其它用户的种子历史(如果用户隐私等级未设置为"强")； 可以删除自己上传的字幕。',
    },
    {
      id: 3,
      name: "Elite User",
      nameAka: ["发热"],
      interval: "P8W",
      downloaded: "150GB",
      ratio: 1.55,
      seedingBonus: 80000,
      privilege: "Elite User及以上用户封存账号后不会被删除。",
    },
    {
      id: 4,
      name: "Crazy User",
      nameAka: ["低烧"],
      interval: "P15W",
      downloaded: "500GB",
      ratio: 2.05,
      seedingBonus: 150000,
      privilege: "得到两个邀请名额；可以在做种/下载/发布的时候选择匿名模式。",
    },
    {
      id: 5,
      name: "Insane User",
      nameAka: ["中烧"],
      interval: "P25W",
      downloaded: "750GB",
      ratio: 2.55,
      seedingBonus: 250000,
      privilege: "可以查看普通日志。",
    },
    {
      id: 6,
      name: "Veteran User",
      nameAka: ["高烧"],
      interval: "P40W",
      downloaded: "1.5TB",
      ratio: 3.05,
      seedingBonus: 400000,
      isKept: true,
      privilege:
        "免除增量考核；得到三个邀请名额；可以查看其它用户的评论、帖子历史。Veteran User及以上用户会永远保留账号。",
    },
    {
      id: 7,
      name: "Extreme User",
      nameAka: ["烧糊涂"],
      interval: "P60W",
      downloaded: "3TB",
      ratio: 3.55,
      seedingBonus: 600000,
      isKept: true,
      privilege: "可以更新过期的外部信息；可以查看Extreme User论坛。",
    },
    {
      id: 8,
      name: "Ultimate User",
      nameAka: ["走火入魔"],
      interval: "P80W",
      downloaded: "5TB",
      ratio: 4.05,
      seedingBonus: 800000,
      isKept: true,
      privilege: "得到五个邀请名额。",
    },
    {
      id: 9,
      name: "HDtime Master",
      nameAka: ["骨灰"],
      interval: "P100W",
      downloaded: "10TB",
      ratio: 4.55,
      seedingBonus: 1000000,
      isKept: true,
      privilege: "得到十个邀请名额。",
    },
  ],
};

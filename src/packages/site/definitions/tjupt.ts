/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/tjupt.yml
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/tjupt.org/config.json
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/tjupt.json
 */
import { set } from "es-toolkit/compat";
import Sizzle from "sizzle";

import { ETorrentStatus, type IElementQuery, type ISiteMetadata, type IUserInfo } from "../types";
import NexusPHP, { CategoryInclbookmarked, CategoryIncldead, SchemaMetadata } from "../schemas/NexusPHP";

// TJUPT 中的 selector.search.progress 以及 selector.search.status 被其他站公用
export const selectorSearchProgress: IElementQuery = {
  selector: ["div.probar_b1, div.probar_b2, div.probar_b3"],
  attr: "style",
  filters: [
    (query: string) => {
      query = query || "";
      const queryMatch = query.match(/width:([ \d.]+)%/);
      return queryMatch && queryMatch.length >= 2 ? parseFloat(queryMatch[1]) : 0;
    },
  ],
};

export const selectorSearchStatus: IElementQuery = {
  selector: ['div[class*="probar_a"]'],
  attr: "class",
  filters: [
    (query: string) => {
      const queryMatch = query.match(/probar_[ab]([123])/);
      if (queryMatch && queryMatch.length >= 2) {
        switch (parseInt(queryMatch[1])) {
          case 1: // "正在下载，进度至"
            return ETorrentStatus.downloading;
          case 2: // "已下载，正在做种";
            return ETorrentStatus.seeding;
          case 3: // "下载过，已完成" or "下载过，未完成，进度至"
            return ETorrentStatus.inactive;
        }
      }
      return ETorrentStatus.unknown;
    },
  ],
};

const baseUserDetailsFields =
  SchemaMetadata.userInfo.process!.find((item) => item.requestConfig.url === "/userdetails.php")?.fields ?? [];

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "zh-CN",

  id: "tjupt",
  name: "北洋园PT",
  aka: ["北洋园", "TP"],
  schema: "NexusPHP",
  type: "private",
  urls: ["uggcf://gwhcg.bet/", "uggcf://jjj.gwhcg.bet/"],

  /**
   * announce 走 `tracker-public` 子域（rot13 见下值，与站点页相同）。该子域的父域正是站点页域名，
   * 现有「父域逐级回溯」已能从它认出本站点；这里仍按 #1734 显式登记 announce 域，避免日后
   * 站点页域名调整后反查失效。
   * 2026-11-20 实测：announce.php 返回 200 与 bencode（`d14:failure reason18:丢失关键信息e`）。
   */
  trackerUrls: ["uggcf://genpxre-choyvp.gwhcg.bet/"],

  description:
    "TJUPT是天津市首个、全国前列的校园Private Tracker，建立于2010年，" +
    "由天津大学信网协会和天外天共同开发的，旨在为大家建立一个更好的资源共享环境，提高资源水准。",
  tags: ["教育网", "影视", "综合"],
  collaborator: ["tongyifan", "echo094", "Rhilip"],

  category: [
    {
      name: "类型",
      key: "cat",
      options: [
        { name: "电影", value: 401 },
        { name: "剧集", value: 402 },
        { name: "综艺", value: 403 },
        { name: "资料", value: 404 },
        { name: "动漫", value: 405 },
        { name: "音乐", value: 406 },
        { name: "体育", value: 407 },
        { name: "软件", value: 408 },
        { name: "游戏", value: 409 },
        { name: "纪录片", value: 411 },
        { name: "移动视频", value: 412 },
        { name: "其他", value: 410 },
      ],
      cross: { mode: "brackets" },
    },
    CategoryIncldead,
    {
      name: "显示促销种子？",
      key: "spstate",
      options: [
        { name: "全部", value: 0 },
        { name: "普通", value: 1 },
        { name: "2倍上传", value: 3 },
      ],
      cross: false,
    },
    {
      name: "显示推荐？",
      key: "picktype",
      options: [
        { name: "全部", value: 0 },
        { name: "普通", value: 1 },
        { name: "热门", value: 2 },
        { name: "经典", value: 3 },
        { name: "推荐", value: 4 },
        { name: "0day", value: 5 },
        { name: "IMDB TOP 250", value: 6 },
      ],
      cross: false,
    },
    CategoryInclbookmarked,
    {
      name: "显示保种？",
      key: "keepseed",
      options: [
        { name: "全部", value: 0 },
        { name: "仅保种", value: 1 },
        { name: "非保种", value: 2 },
      ],
      cross: false,
    },
  ],

  officialGroupPattern: [/TJUPT$/],

  search: {
    ...SchemaMetadata.search,
    advanceKeywordParams: {
      ...SchemaMetadata.search.advanceKeywordParams,
      douban: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          set(config!, "params.search_area", 5); // params "&search_area=5"
          return config!;
        },
      },
    },
    selectors: {
      ...SchemaMetadata.search.selectors,
      rows: { selector: "table.torrents:last > tbody > tr:gt(0):not(:last)" },
      progress: selectorSearchProgress,
      status: selectorSearchStatus,
      tags: [
        { name: "H&R", selector: "*", color: "red" },
        { name: "禁转", selector: ".tag.tag-exclusive", color: "red" },
        { name: "官方", selector: ".tag.tag-tjupt", color: "light-blue" },
        { name: "驻站", selector: ".tag.tag-internal-team", color: "green" },
        { name: "中字", selector: ".tag.tag-chinese", color: "light-green" },
        { name: "应求", selector: ".tag.tag-response", color: "indigo" },
        { name: "保种", selector: ".tag.tag-keepseed", color: "#FF6666" },
        { name: "竞价置顶", selector: ".tag.tag-sticky", color: "yellow" },
        { name: "加速中", selector: ".tag.tag-speedup", color: "pink" },
        { name: "救活", selector: ".tag.tag-reseed", color: "indigo" },
        { name: "推荐", selector: ".tag.tag-recommended", color: "#CC3399" },
      ],
    },
  },

  list: [
    ...SchemaMetadata.list,
    {
      urlPattern: ["/speedup.php"], // additional page
    },
  ],

  userInfo: {
    ...SchemaMetadata.userInfo,
    selectors: {
      ...SchemaMetadata.userInfo.selectors,
      uploaded: {
        selector: ["td.rowhead:contains('上传量') + td"],
        filters: [{ name: "parseSize" }],
      },
      messageCount: {
        ...SchemaMetadata.userInfo.selectors!.messageCount,
        selector: ["#msg-bar a[href*='messages.php'] strong"],
      },
      hnrPreWarning: {
        text: 0,
        selector: ["#info_block a[href*='hnr_details.php']:last"],
        filters: [{ name: "parseNumber" }],
      },
    },
    // v2 首页 /index.php 会跳转到 /v2/ SPA；经典 /userdetails.php 不带 id 即返回当前登录用户的资料页，
    // 可一次取到 id 与其余字段，无需再请求首页或依赖缓存的 id。
    process: [
      {
        requestConfig: { url: "/userdetails.php", responseType: "document" },
        fields: ["id", ...baseUserDetailsFields],
      },
      {
        requestConfig: { url: "/bonus.php", params: { show: "description" }, responseType: "document" },
        fields: ["bonusPerHour"],
      },
    ],
  },

  levelRequirements: [
    {
      id: 1,
      name: "无名小辈",
      nameAka: ["User"],
      privilege: "初始等级，欢迎来到北洋园PT；发布/下载种子；求种区求种；查看种子NFO。",
    },
    {
      id: 2,
      name: "拜师学艺",
      nameAka: ["Power User"],
      interval: "P4W",
      snatches: 20,
      seedingTime: "P30D",
      uploaded: "50GiB",
      hnrUnsatisfied: 0, // tjupt 的 H&R 机制为100分满分制，100分即 hnrUnsatisfied = 0
      bonus: 10000, // 实际是升级花费的魔力值
      privilege: "查看用户列表；请求续种；查看其他用户种子历史（隐私等级不为高时）；删除自己上传的字幕。",
    },
    {
      id: 3,
      name: "持剑下山",
      nameAka: ["Elite User"],
      interval: "P8W",
      snatches: 60,
      seedingTime: "P120D",
      uploaded: "200GiB",
      hnrUnsatisfied: 0,
      bonus: 30000,
      privilege: "封存账号后不会被删除。",
    },
    {
      id: 4,
      name: "初入江湖",
      nameAka: ["Crazy User"],
      interval: "P16W",
      snatches: 150,
      seedingTime: "P450D",
      uploaded: "800GiB",
      uploads: 1,
      hnrUnsatisfied: 0,
      bonus: 80000,
      privilege: "首次升级至此等级时将获得1个永久邀请；发送邀请；做种/下载/发布时可以选择匿名。",
    },
    {
      id: 5,
      name: "小有名气",
      nameAka: ["Insane User"],
      interval: "P28W",
      snatches: 300,
      seedingTime: "P1500D",
      uploaded: "2000GiB",
      uploads: 5,
      hnrUnsatisfied: 0,
      bonus: 150000,
      privilege: "首次升级至此等级时将获得1个永久邀请；查看普通日志。",
    },
    {
      id: 6,
      name: "威震一方",
      nameAka: ["Veteran User"],
      interval: "P48W",
      snatches: 600,
      seedingTime: "P4200D",
      uploaded: "5000GiB",
      uploads: 10,
      hnrUnsatisfied: 0,
      bonus: 300000,
      isKept: true,
      privilege: "首次升级至此等级时将获得1个永久邀请；查看其它用户的评论、帖子历史；永久保留账号。",
    },
    {
      id: 7,
      name: "横扫群雄",
      nameAka: ["Extreme User"],
      interval: "P72W",
      snatches: 1000,
      seedingTime: "P28000D",
      uploaded: "10000GiB",
      uploads: 15,
      hnrUnsatisfied: 0,
      bonus: 400000,
      isKept: true,
      privilege: "首次升级至此等级时将获得1个永久邀请。",
    },
    {
      id: 8,
      name: "开宗立派",
      nameAka: ["Ultimate User"],
      interval: "P100W",
      snatches: 1800,
      seedingTime: "P90000D",
      uploaded: "20000GiB",
      uploads: 30,
      hnrUnsatisfied: 0,
      bonus: 600000,
      isKept: true,
      privilege: "首次升级至此等级时将获得2个永久邀请。",
    },
    {
      id: 9,
      name: "天下无敌",
      nameAka: ["Nexus Master"],
      interval: "P132W",
      snatches: 3000,
      seedingTime: "P300000D",
      uploads: 50,
      uploaded: "50000GiB",
      hnrUnsatisfied: 0,
      bonus: 1000000,
      isKept: true,
      privilege: "首次升级至此等级时将获得3个永久邀请。",
    },
    {
      id: 100,
      name: "西域来客",
      nameAka: ["VIP"],
      groupType: "vip",
      privilege: "对本站有特殊贡献的用户（如捐赠、美工等）、友站合作账号等；免除自动降级；不记录下载量；免除HnR考核。",
    },
    {
      id: 200,
      name: "扫地僧",
      nameAka: ["Retiree"],
      groupType: "manager",
      privilege: "退休的管理组成员，具体规则请见管理组成员退休待遇。",
    },
    {
      id: 201,
      name: "龙门镖局",
      nameAka: ["Uploader"],
      groupType: "manager",
      privilege:
        "由管理组审核后手动提升；发布员、TJUPT官方小组成员及其他驻站小组发布者，站点资源发布的主力军，为站点带来优质资源，并完成每月的考核任务；" +
        "查看匿名用户的真实身份；每月魔力值奖励和邀请码奖励（根据发种情况浮动）。",
    },
    {
      id: 202,
      name: "六扇门",
      nameAka: ["Moderator"],
      groupType: "manager",
      privilege:
        "由管理组审核后手动提升；种子管理，负责各自大类的种子审核、发布及规则制定、修改，参与管理组会议和站点事务决策；" +
        "查看管理组信箱、举报信箱；编辑种子信息，删除种子，设置置顶和种子优惠，管理候选和字幕区；" +
        "编辑、删除论坛帖子/种子评论；查看用户基础信息；拥有无限量邀请权限；每周魔力值奖励。",
    },
    {
      id: 203,
      name: "中枢六部",
      nameAka: ["Administrator"],
      groupType: "manager",
      privilege:
        "由管理组内部任命，请通过管理组内部申请；站点综合管理，负责站点日常事务统筹安排；" +
        "管理用户账号信息；发送全员消息、设置全局优惠、设置IP地址封禁及其它敏感操作；" +
        "修改站点友链、论坛板块、种子板块、规则、常见问题、公告等站点信息；发放魔力值、批量邀请用户。",
    },
    {
      id: 204,
      name: "锦衣卫",
      nameAka: ["SysOp"],
      groupType: "manager",
      privilege: "由管理组审核后手动提升；程序员，负责站点功能开发/维护；修改站点设定；管理站点代码、服务器等。",
    },
    {
      id: 205,
      name: "九五之尊",
      nameAka: ["Staff Leader"],
      groupType: "manager",
      privilege:
        "由管理组内部任命，请通过管理组内部申请；总管理员，统筹管理站点事务，拥有站点全部操作权限；" +
        "管理捐赠；管理管理组任命；其他未被提及的权限...",
    },
  ],
};

export default class TJUPT extends NexusPHP {
  protected override async parseUserInfoForUploads(flushUserInfo: Partial<IUserInfo>): Promise<Partial<IUserInfo>> {
    const { data: classesResponse } = await this.request({
      url: "/classes.php",
      responseType: "document",
    });

    if (classesResponse) {
      const uploadSpan = Sizzle("tr#9 li span:contains('≥1'):first", classesResponse as Document);
      if (uploadSpan.length > 0) {
        const text = uploadSpan[0].textContent?.trim();
        if (text) {
          // 查找包含 {x}/50 格式的文本
          const matchUploads = text.match(/(\d+)\/50/);
          if (matchUploads) {
            flushUserInfo.uploads = parseInt(matchUploads[1]);
          }
        }
      }

      const snatchesSpan = Sizzle("tr#9 li span:contains('>200MiB'):first", classesResponse as Document);
      if (snatchesSpan.length > 0) {
        const text = snatchesSpan[0].textContent?.trim();
        if (text) {
          const matchSnatches = text.match(/(\d+)\/3000/);
          if (matchSnatches) {
            flushUserInfo.snatches = parseInt(matchSnatches[1]);
          }
        }
      }

      const seedingTimeSpan = Sizzle("tr#9 li span:contains('/300000'):first", classesResponse as Document);
      if (seedingTimeSpan.length > 0) {
        const text = seedingTimeSpan[0].textContent?.trim();
        if (text) {
          const matchSeedingTime = text.match(/([\d.]+)\/300000/);
          if (matchSeedingTime) {
            flushUserInfo.seedingTime = Math.floor(parseFloat(matchSeedingTime[1]) * 86400);
          }
        }
      }
    }

    if (typeof flushUserInfo.uploads === "undefined") {
      flushUserInfo.uploads = 0;
    }

    if (typeof flushUserInfo.snatches === "undefined") {
      flushUserInfo.snatches = 0;
    }

    if (typeof flushUserInfo.seedingTime === "undefined") {
      flushUserInfo.seedingTime = 0;
    }

    return flushUserInfo;
  }
}

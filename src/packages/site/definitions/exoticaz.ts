/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/ExoticaZ.cs
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/exoticaz.json
 */
import { ISiteMetadata, ISearchInput, IAdvancedSearchRequestConfig, ITorrent, ITorrentTag } from "../types";
import AvistazNetwork, { SchemaMetadata, avzNetDiscountMap, IAvzNetRawTorrent } from "../schemas/AvistazNetwork.ts";

const categoryMap: Record<number, string> = {
  1: "Video Clips",
  2: "Video Pack",
  3: "Siterip Pack",
  4: "Pornstar Pack",
  5: "DVD",
  6: "BluRay",
  7: "Photo Pack",
  8: "Books & Magazines",
};

const resolutionMap: Record<number, string> = {
  1: "240p",
  2: "360p",
  3: "480p",
  4: "720p",
  5: "1080p",
  6: "2160p",
  7: "4320p",
  8: "VR 180°",
  9: "VR 360°",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  id: "exoticaz",
  name: "ExoticaZ",
  aka: ["Exo", "YourExotic"],
  description: "ExoticaZ (YourExotic) is a Private Torrent Tracker of AvistaZ Network for porn",
  tags: ["成人"],
  timezoneOffset: "+0100",

  type: "private",
  schema: "AvistazNetwork",

  urls: ["uggcf://rkbgvpnm.gb/"],
  legacyUrls: ["uggcf://gbeeragf.lbherkbgvp.pbz/"],

  collaborator: [""],

  category: [
    {
      name: "搜索入口",
      key: "entry",
      notes: "请选中成人以开启搜索",
      options: [{ name: "成人", value: "adult" }],
      cross: false,
      generateRequestConfig: (_selectedCategories) => {
        return { params: {} } as IAdvancedSearchRequestConfig;
      },
    },
    {
      name: "分类",
      key: "category",
      keyPath: "params",
      options: Object.entries(categoryMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "分辨率",
      key: "res",
      keyPath: "params",
      options: Object.entries(resolutionMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "促销",
      key: "discount",
      keyPath: "params",
      options: Object.entries(avzNetDiscountMap).map(([value, name]) => ({ name, value: Number(value) })),
      cross: { mode: "appendQuote" },
    },
    {
      name: "类型",
      key: "type",
      keyPath: "params",
      options: [
        { name: "Popular", value: "popular" },
        { name: "Asian", value: "asian" },
        { name: "Non-asian", value: "non_asian" },
        { name: "Softcore", value: "softcore" },
        { name: "Uncensored", value: "uncensored" },
        { name: "Censored", value: "censored" },
        { name: "Transexual", value: "transexual" },
      ],
      cross: { mode: "append", key: "" },
    },
  ],

  search: {
    ...SchemaMetadata.search,
    advanceKeywordParams: {
      imdb: { enabled: false },
      tvdb: { enabled: false },
      tmdb: { enabled: false },
    },
  },

  searchEntry: {
    area_adult: { name: "成人", enabled: false },
  },

  list: [
    // 种子列表页
    {
      urlPattern: ["/torrents"],
      mergeSearchSelectors: false,
      selectors: {
        rows: {
          selector: "#content-area > div.card.mt-2 > div.card-body.p-2 > div.table-responsive > table > tbody > tr",
        },

        id: {
          selector: "div.mb-1 a[href*='/torrent/']",
          attr: "href",
          filters: [
            (href: string) => {
              const torrentIdMatch = href.match(/\/torrent\/(\d+)/);
              if (torrentIdMatch && torrentIdMatch[1]) {
                return torrentIdMatch[1];
              }
              return undefined;
            },
          ],
        },
        title: { selector: "div.mb-1 a[href*='/torrent/']" },
        category: { selector: ".category-icon[data-original-title]", attr: "data-original-title" },
        url: { selector: "div.mb-1 a[href*='/torrent/']", attr: "href" },
        link: { selector: "div.align-top a[href*='/download/torrent/']", attr: "href" },
        // time显示为1 minute/1 hour，放弃获取
        size: { selector: "td:nth-child(5)", filters: [{ name: "parseSize" }] },

        seeders: { selector: "td:nth-child(6)" },
        leechers: { selector: "td:nth-child(7)" },
        completed: { selector: "td:nth-child(8)" },
      },
    },
    // 下载历史页和HR页
    {
      urlPattern: ["/profile/(.+)/history"],
      mergeSearchSelectors: false,
      selectors: {
        subTitle: { text: "" },
        comments: { text: "N/A" },
        rows: { selector: "div.card-body.p-2 > div.table-responsive > table > tbody > tr" },

        id: {
          selector: "div.mb-1 a[href*='/torrent/']",
          attr: "href",
          filters: [
            (href: string) => {
              const torrentIdMatch = href.match(/\/torrent\/(\d+)/);
              if (torrentIdMatch && torrentIdMatch[1]) {
                return torrentIdMatch[1];
              }
              return undefined;
            },
          ],
        },
        title: { selector: "div.mb-1 a[href*='/torrent/']", attr: "title" },
        // Bootstrap tooltip 初始化后会将 title 移至 data-original-title
        category: { selector: "i.category-icon", attr: "data-original-title" },
        url: { selector: "div.mb-1 a[href*='/torrent/']", attr: "href" },
        link: { selector: "div.float-right a[href*='/download/torrent/']", attr: "href" },
        // 通过 div.d-block 父上下文限定范围，避免与行内其他同色 span 冲突，同时不依赖 title 属性
        size: { selector: "div.d-block span.text-yellow", filters: [{ name: "parseSize" }] },
        seeders: { selector: "div.d-block span.text-green.mr-2" },
        leechers: { selector: "div.d-block span.text-red.mr-2" },
        completed: { selector: "div.d-block span.text-blue.mr-2" },
      },
    },
  ],

  detail: {
    urlPattern: ["/torrent/"],
    selectors: {
      ...SchemaMetadata.detail.selectors!,
      title: {
        selector: "table.table tr:contains('Title') td:nth-child(2)",
        elementProcess: (element) => {
          const text = element.textContent.trim();
          // 匹配 [xxxx-xxxx] 格式
          const match = text.match(/\[([^\]]+)\]/);
          // 如果匹配到就返回括号内的内容,否则返回原文本
          return match ? match[1] : text;
        },
      },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Leech",
      privilege: "Can download 1 torrent a day. Limited to download torrents uploaded 1 week ago. Cannot upload.",
    },
    {
      id: 2,
      name: "Newbie",
      privilege: "Can download 5 torrents a day. Cannot upload. Cannot use RSS.",
    },
    {
      id: 3,
      name: "Member",
      alternative: [{ ratio: 1 }, { interval: "P1W" }],
      privilege: "Can download 100 torrents a day. Can upload. Can use RSS (must enable it in My Account settings).",
    },
    {
      id: 100,
      name: "V.I.P.",
      groupType: "vip",
      privilege: "Can download 200 torrents a day. Can upload.",
    },
    // Staff Classes
    {
      id: 200,
      name: "Uploader",
      groupType: "manager",
      privilege: "Can upload.",
    },
    {
      id: 201,
      name: "Editor",
      groupType: "manager",
      privilege: "Can upload.",
    },
    { id: 203, name: "Moderator", groupType: "manager" },
    { id: 204, name: "Admin", groupType: "manager" },
    { id: 205, name: "Super Admin", groupType: "manager" },
  ],

  userInputSettingMeta: [...SchemaMetadata.userInputSettingMeta!],

  /*
    应站点要求，本站不提供任何形式的用户信息，因此显式把 `userInfo` 置空，本站只保留搜索能力：
    · 置空后索引里的 `hasUserInfo` 为 false，「获取个人信息」开关被禁用、后台也不再抓取用户数据；
    · 搜索不受影响：仍按上方 `userInputSettingMeta` 的 username / password / pid 换取 API token；
    · 本站的 `levelRequirements` 与引擎里的 `userInfo.selectors.levelName` 均保留不动，
      日后要恢复只需删掉这一行（引擎侧的抓取开关见 ../schemas/AvistazNetwork.ts）。
    > User information will never be available in any form or API, as we respect the privacy and confidentiality of user information.
    @refs: https://github.com/pt-plugins/PT-Plugin-Plus/issues/996#issuecomment-1057856310
  */
  userInfo: undefined,
};

export interface IExoRawTorrent extends IAvzNetRawTorrent {
  asian: boolean;
  softcore: boolean;
  censored: boolean;
  gay: boolean;
  transexual: boolean;
  studios: string[];
  performers: {
    [key: string]: string;
  };
  tags: {
    [key: string]: string;
  };
}

export default class Exoticaz extends AvistazNetwork {
  protected override parseTorrentRowForTags(
    torrent: Partial<ITorrent>,
    row: IExoRawTorrent,
    searchConfig: ISearchInput,
  ): Partial<ITorrent> {
    const extendTorrent = super.parseTorrentRowForTags(torrent, row, searchConfig);
    const tags: ITorrentTag[] = extendTorrent.tags || [];

    // 处理副标题相关逻辑
    const performersObject = row.performers;
    const performersNames = performersObject ? Object.values(performersObject) : [];
    const performersStr = performersNames.join(" / ");
    const tagsObject = row.tags;
    const tagsNames = tagsObject ? Object.values(tagsObject) : [];
    const tagsStr = tagsNames.map((name) => `#${name}`).join(" ");
    const subTitle = [performersStr, tagsStr].filter(Boolean).join(" | ");
    extendTorrent.subTitle = subTitle;

    const statusTags: Record<string, { name: string }> = {
      asian: { name: "亚洲" },
      softcore: { name: "擦边" },
      censored: { name: "有码" },
      gay: { name: "gay" },
      transexual: { name: "trans" },
    };
    for (const key of Object.keys(statusTags)) {
      if (key in row && (row as Record<string, any>)[key] === true) {
        tags.push(statusTags[key as keyof typeof statusTags]);
      }
    }
    extendTorrent.tags = tags;

    return extendTorrent;
  }
}

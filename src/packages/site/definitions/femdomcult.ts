/**
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/dev/resource/sites/femdomcult.org/config.json
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/femdomcult.yml
 * @Issue https://github.com/pt-plugins/PT-depiler/issues/143
 *
 * 站点使用 Luminance 源码（Gazelle 的分支）。Jackett 注释指出：其 ajax.php API 需要额外的
 * auth=<authkey> 参数，且 API 缺少海报图等信息，因此 Jackett 选择网页抓取而非走 API。
 */
import { type ISiteMetadata } from "../types";
import { SchemaMetadata } from "../schemas/Luminance";
import { buildCategoryOptionsFromDict } from "../utils";

const categoryMap: Record<number, string> = {
  0: "其他",
  58: "业余/主流",
  59: "Femdom",
  60: "动漫漫画",
  61: "音频",
  62: "Femdom VIP",
  63: "恋物癖",
  64: "Gts-Vore-Crush",
  65: "Scat",
  66: "Transdom",
  68: "恋物癖 VIP",
  69: "Lezdom",
  70: "POV",
  71: "Strapon",
  72: "图片",
  73: "亚洲 Femdom",
  74: "女性肌肉",
  75: "虚拟现实",
  76: "游戏",
  77: "未知与低质量",
  78: "电子书",
};

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,
  version: 1,
  lang: "en-US",
  id: "femdomcult",
  name: "Femdomcult",
  aka: ["FDC"],
  description: "Femdomcult is a Private Torrent Tracker for FETISH 3X",
  tags: ["成人", "XXX"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "Luminance",

  urls: ["uggcf://srzqbzphyg.bet/"],

  category: [
    {
      name: "类别",
      key: "filter_cat",
      options: buildCategoryOptionsFromDict(categoryMap),
      cross: { mode: "appendQuote" },
    },
    {
      name: "优惠",
      key: "filter_freeleech",
      options: [{ name: "仅免费", value: 1 }],
    },
  ],

  search: {
    ...SchemaMetadata!.search!,
    requestConfig: {
      ...SchemaMetadata!.search!.requestConfig!,
      params: {
        order_by: "time",
        order_way: "desc",
      },
    },
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      ...SchemaMetadata!.search!.selectors!,
      category: {
        selector: "td.cats_col > div",
        attr: "title",
        filters: [(title: string) => title?.trim() || undefined],
      },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Beginner",
      privilege:
        "Can upload, can vote on requests but is limited to downloading a total of 10GB per 24 hours (includes freeleech).",
    },
    {
      id: 2,
      name: "Perv",
      interval: "P1W",
      uploaded: "10GB",
      ratio: 0.7,
      privilege:
        "Can make content requests in Requests area, can access Top 10, can use the notifications system, can bookmark torrents, can create collages and can create a personal collage.",
    },
    {
      id: 3,
      name: "Member",
      interval: "P4W",
      uploaded: "25GB",
      ratio: 1.05,
      uploads: 10,
      privilege:
        "Can view site statistics, can create polls in the forums, can add multiple tags at once, can access the invite forums, can set and can use a torrent signature.",
    },
    {
      id: 4,
      name: "Senior Member",
      interval: "P4W",
      uploaded: "1TB",
      ratio: 1.05,
      uploads: 50,
      privilege: "Can use advanced bbcode tags and can download multiple torrents at once.",
    },
    {
      id: 5,
      name: "Uploader",
      interval: "P8W",
      uploaded: "5TB",
      ratio: 1.05,
      uploads: 150,
      privilege: "Can make freeleech torrents and can use invites when necessary.",
    },
  ],
};

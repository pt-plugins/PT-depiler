/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/BitHDTV.cs
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/bithdtv.json
 */
import type { ISearchInput, ISiteMetadata, ITorrent } from "../types";
import PrivateSite from "../schemas/AbstractPrivateSite";
import { buildCategoryOptionsFromDict } from "../utils";

/**
 * Bit-HDTV —— 老式 TBDev 风格 HD 私有站（英文界面，站点时间显示 UTC）。
 *
 * 依据：
 *  - Jackett `BitHDTV.cs`（搜索参数、分类 id 6-12、行结构、bgcolor 优惠色）；
 *  - pre-dessert-sites `bithdtv.json`（搜索/用户信息 XPath 选择器）；
 *  - 2026 站内用户等级页截图（等级要求与权限文案）。
 */
const categoryMap: Record<number, string> = {
  6: "HQ Audio",
  7: "Movies",
  8: "Music Videos",
  9: "Other",
  10: "TV",
  11: "XXX",
  12: "TV/Seasonpack",
};

const nextSiblingText = (element: Element): string => element.nextSibling?.textContent?.trim() ?? "";

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",

  id: "bithdtv",
  name: "Bit-HDTV",
  aka: ["BHDTV", "BiT-HDTV"],
  description: "Bit-HDTV is a Private HD Torrent Tracker for MOVIES / TV / AUDIO.",
  tags: ["影视", "音乐", "综合"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["https://www.bit-hdtv.com/"],

  category: [
    {
      name: "类别",
      key: "cat",
      options: buildCategoryOptionsFromDict(categoryMap),
    },
  ],

  search: {
    requestConfig: {
      url: "/torrents.php",
      responseType: "document",
      params: {
        options: 0,
        cat: 0,
        subcat: 0,
        resolution: 0,
        free: 0,
      },
    },
    keywordPath: "params.search",
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      rows: { selector: "#torrents-index-table-body > tr" },
      id: {
        selector: "a[href*='details.php?id=']",
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      title: {
        selector: "a[href*='details.php?id=']",
        elementProcess: (element: Element) => {
          return (element.getAttribute("title") || element.textContent || "").trim() || undefined;
        },
      },
      url: {
        selector: "a[href*='details.php?id=']",
        attr: "href",
      },
      link: {
        selector: "a[href*='download.php?id=']",
        attr: "href",
      },
      category: {
        selector: "a[href*='?cat=']",
        attr: "href",
        filters: [{ name: "querystring", args: ["cat"] }, (cat: string) => categoryMap[Number(cat)] ?? "Other"],
      },
      size: { selector: "td:nth-child(7)", filters: [{ name: "parseSize" }] },
      completed: { selector: "td:nth-child(8)", filters: [{ name: "parseNumber" }] },
      seeders: { selector: "td:nth-child(9)", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "td:nth-child(10)", filters: [{ name: "parseNumber" }] },
      time: {
        selector: "td:nth-child(6)",
        filters: [{ name: "parseTime", args: ["yyyy-MM-dd HH:mm:ss"] }],
      },
      tags: [
        {
          name: "Free",
          selector: "img.pro_free, img.pro_free2up, td.embedded:contains('Free')",
          color: "blue",
        },
        {
          name: "2xFree",
          selector: "img.pro_free2up",
          color: "green",
        },
        {
          name: "2xUp",
          selector: "img.pro_2up, img.pro_50pctdown2up, td.embedded:contains('2x up')",
          color: "lime",
        },
        {
          name: "50%",
          selector: "img.pro_50pctdown",
          color: "deep-orange-darken-1",
        },
        {
          name: "30%",
          selector: "img.pro_30pctdown",
          color: "indigo",
        },
        {
          name: "H&R",
          selector: "img.hr, img.hitrun, td.embedded:contains('H&R')",
          color: "red",
        },
      ],
    },
  },

  list: [
    {
      urlPattern: ["/torrents\\.php"],
    },
  ],

  userInfo: {
    pickLast: ["id", "name"],
    process: [
      {
        requestConfig: { url: "/torrents.php", responseType: "document" },
        fields: ["id", "name", "uploaded", "downloaded", "ratio", "bonus"],
      },
      {
        requestConfig: { url: "/userdetails.php", responseType: "document" },
        assertion: { id: "params.id" },
        fields: ["levelName", "joinTime", "lastAccessAt", "seeding", "seedingSize"],
      },
    ],
    selectors: {
      id: {
        selector: "table#statusbar a[href*='userdetails.php?id=']",
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      name: {
        selector: ["table#statusbar a[href*='userdetails.php?id=']"],
        text: "",
      },
      uploaded: {
        selector: ["table#statusbar", "#statusbar"],
        elementProcess: (element: Element) => {
          const match = (element.textContent ?? "").match(/(?:Uploaded:|UL:)\s*([\d.,]+\s*[KMGTP]?i?B)/i);
          return match?.[1];
        },
        filters: [{ name: "parseSize" }],
        text: 0,
      },
      downloaded: {
        selector: ["table#statusbar", "#statusbar"],
        elementProcess: (element: Element) => {
          const match = (element.textContent ?? "").match(/(?:Downloaded:|DL:)\s*([\d.,]+\s*[KMGTP]?i?B)/i);
          return match?.[1];
        },
        filters: [{ name: "parseSize" }],
        text: 0,
      },
      ratio: {
        selector: ["table#statusbar", "#statusbar"],
        elementProcess: (element: Element) => {
          const match = (element.textContent ?? "").match(/(?:Share ratio:|Ratio:)\s*([\d.]+|∞|Inf(?:inity)?)/i);
          return match?.[1];
        },
        filters: [{ name: "parseNumber" }],
        text: 0,
      },
      bonus: {
        selector: ["table#statusbar", "#statusbar"],
        elementProcess: (element: Element) => {
          const match = (element.textContent ?? "").match(/Bonus:\s*([\d.,]+)/i);
          return match?.[1];
        },
        filters: [{ name: "parseNumber" }],
        text: 0,
      },
      levelName: {
        selector: ["b a[href*='userdetails.php']", "body"],
        elementProcess: (element: Element) => {
          if (element.tagName.toLowerCase() !== "body") {
            const bold = element.closest("b");
            const match = (bold?.nextSibling?.textContent ?? "").match(/\(([^)]+)\)/);
            if (match) return match[1].trim();
          }
          const known = ["Peasant", "User", "Power User", "Elite User", "Insane User", "Veteran User", "VIP"];
          const match = (element.textContent ?? "").match(new RegExp(`\\((${known.map(escapeRegExp).join("|")})\\)`));
          return match?.[1];
        },
      },
      joinTime: {
        selector: ["b:contains('Join date')"],
        elementProcess: (element: Element) => {
          const match = nextSiblingText(element).match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/);
          return match ? `${match[1].replace(" ", "T")}+00:00` : undefined;
        },
        filters: [{ name: "parseTime" }],
      },
      lastAccessAt: {
        selector: ["b:contains('Last seen')"],
        elementProcess: (element: Element) => {
          const match = nextSiblingText(element).match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/);
          return match ? `${match[1].replace(" ", "T")}+00:00` : undefined;
        },
        filters: [{ name: "parseTime" }],
      },
      seeding: {
        selector: ["b:contains('Seeding torrents')"],
        elementProcess: (element: Element) => nextSiblingText(element).match(/(\d+)/)?.[1],
        filters: [{ name: "parseNumber" }],
      },
      seedingSize: {
        selector: ["b:contains('Seeding size')"],
        elementProcess: (element: Element) => nextSiblingText(element).match(/([\d.,]+\s*[KMGTP]?i?B)/i)?.[1],
        filters: [{ name: "parseSize" }],
      },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Power User",
      interval: "P5W",
      uploaded: "50GB",
      downloaded: "50GB",
      ratio: 1.05,
      privilege:
        "Can view torrent seeders and leechers in torrent details, NFO files and Power User forum; ability to set anonymous for seeding/leeching/uploading.",
    },
    {
      id: 2,
      name: "Elite User",
      interval: "P10W",
      uploaded: "200GB",
      downloaded: "100GB",
      ratio: 2.05,
      privilege:
        "Can view Top 10 and Log; get 3 invites; ability to set anonymous for seeding/leeching/uploading; access to Invites Forum Thread; ability to send invites.",
    },
    {
      id: 3,
      name: "Insane User",
      interval: "P15W",
      uploaded: "500GB",
      downloaded: "150GB",
      ratio: 3.05,
    },
    {
      id: 4,
      name: "Veteran User",
      interval: "P20W",
      uploaded: "1TB",
      downloaded: "250GB",
      ratio: 4.05,
      privilege: "Ability to set custom title in profile; access to Veteran forum.",
    },
  ],
};

export default class BitHDTV extends PrivateSite {
  /**
   * 列表行用 bgcolor 表示优惠类型（Jackett BitHDTV.cs 与 PDS bithdtv.json 一致）：
   *  - #DDDDDD 灰：下载 1x、上传 2x
   *  - #FFFF99 黄：免费（Free）
   *  - #CCFF99 绿：免费 + 2x 上传（2xFree）
   * 其余为普通种子。优惠标签由 promotion 归一层根据 factor 自动派生。
   */
  protected override fixParsedTorrent(
    torrent: ITorrent,
    row: Element | Document | object,
    _searchConfig: ISearchInput,
  ): ITorrent {
    if (row instanceof Element) {
      const bgcolor = (row.getAttribute("bgcolor") ?? "").toUpperCase();
      if (bgcolor === "#DDDDDD") {
        torrent.downloadVolumeFactor = 1;
        torrent.uploadVolumeFactor = 2;
      } else if (bgcolor === "#FFFF99") {
        torrent.downloadVolumeFactor = 0;
        torrent.uploadVolumeFactor = 1;
      } else if (bgcolor === "#CCFF99") {
        torrent.downloadVolumeFactor = 0;
        torrent.uploadVolumeFactor = 2;
      }
    }
    return torrent;
  }
}

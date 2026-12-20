/**
 * @PTPPDefinitions https://github.com/pt-plugins/PT-Plugin-Plus/blob/master/resource/sites/jptvts.us/config.json
 */
import { ETorrentStatus, type ISiteMetadata } from "../types";
import PrivateSite from "../schemas/AbstractPrivateSite";
import { buildCategoryOptionsFromList, parseSizeString } from "../utils";
import Sizzle from "sizzle";

export const siteMetadata: ISiteMetadata = {
  id: "jptvts",
  version: 1,
  lang: "en-US",
  name: "JPTVTS",
  aka: ["Jptvts.us", "JPTVTS.us"],

  description: "JPTVTS is a Private Torrent Tracker for Japanese TV shows and other media.",
  tags: ["日剧", "综艺"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "AbstractPrivateSite",

  urls: ["https://jptvts.us/"],

  noLoginAssert: {
    matchSelectors: ["form[action*='login.php']"],
  },

  category: [
    {
      name: "类别",
      key: "pcat",
      options: buildCategoryOptionsFromList(["Show All", "Drama", "Movie", "Music", "Variety"]),
    },
    {
      name: "标签",
      key: "flag",
      options: [
        { name: "Freeleech", value: "fl" },
        { name: "Subtitled", value: "subbed" },
        { name: "Resurrected", value: "resd" },
      ],
      cross: { mode: "custom" },
      generateRequestConfig: (selectedOptions) => {
        const params: Record<string, any> = {};
        (selectedOptions as Array<string>).forEach((value) => {
          params[value] = 1;
        });
        return { requestConfig: { params } };
      },
    },
    {
      name: "活跃度",
      key: "deadlive",
      options: [
        { name: "Active Transfers", value: 0 },
        { name: "Include Dead", value: 1 },
        { name: "Only Dead", value: 2 },
        { name: "Need Seed", value: 3 },
      ],
    },
  ],

  search: {
    requestConfig: {
      url: "/get_ttable.php",
      responseType: "document",
      params: {
        pcat: "Show All",
        subbed: "",
        fl: "",
        resd: "",
        p: 0,
        searchstr: "",
        deadlive: 1,
        sortcol: "id",
        sortorder: "desc",
        startdt: "",
        enddt: "",
      },
    },
    keywordPath: "params.searchstr",
    advanceKeywordParams: {
      imdb: false,
    },
    selectors: {
      rows: {
        selector: [
          "table.ttable_headinner > tbody > tr:has(a[href*='torrents-details.php'])",
          "table.ttable_headinner > tr:has(a[href*='torrents-details.php'])",
        ],
      },
      id: {
        selector: "td:nth-child(2) a:first",
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      title: {
        selector: "td:nth-child(2) a:first",
      },
      url: {
        selector: "td:nth-child(2) a:first",
        attr: "href",
      },
      link: {
        selector: ["td:nth-child(3) > [href]", "td:nth-child(3) a[href]"],
        attr: "href",
      },
      category: {
        selector: "td:nth-child(1)",
        elementProcess: (element: Element) => {
          const link = element.querySelector("a.category-link");
          const text = (link?.textContent || element.textContent || "").trim();
          return text.includes(":") ? text.split(":").slice(1).join(":").trim() : text;
        },
      },
      author: {
        selector: "td:nth-child(5)",
      },
      comments: {
        selector: "td:nth-child(6)",
        filters: [{ name: "parseNumber" }],
      },
      size: {
        selector: "td:nth-child(7)",
        filters: [{ name: "parseSize" }],
      },
      seeders: {
        selector: "td:nth-child(8)",
        filters: [{ name: "parseNumber" }],
      },
      leechers: {
        selector: "td:nth-child(9)",
        filters: [{ name: "parseNumber" }],
      },
      completed: {
        selector: "td:nth-child(10)",
        filters: [{ name: "parseNumber" }],
      },
      time: {
        selector: "td:nth-child(11)",
        filters: [(query: string) => "20" + String(query).trim(), { name: "parseTime", args: ["yyyyMMdd HH:mm:ss"] }],
      },
      status: {
        selector: ":self",
        elementProcess: (element: any) => {
          if (!(element instanceof Element)) return ETorrentStatus.unknown;
          if (element.querySelector("td.ttable_seeding font[color='green']")) {
            return ETorrentStatus.seeding;
          }
          if (element.querySelector("td.ttable_seeding font[color='#ff0000']")) {
            return ETorrentStatus.downloading;
          }
          if (element.querySelector("td.ttable_seeding font[color='black']")) {
            return ETorrentStatus.completed;
          }
          return ETorrentStatus.unknown;
        },
      },
      progress: {
        selector: ":self",
        elementProcess: (element: any) => {
          if (!(element instanceof Element)) return 0;
          if (
            element.querySelector("td.ttable_seeding font[color='green']") ||
            element.querySelector("td.ttable_seeding font[color='black']")
          ) {
            return 100;
          }
          return 0;
        },
      },
      tags: [
        {
          name: "Free",
          selector: "img[src='images/freeleech.png']",
          color: "blue",
        },
      ],
    },
  },

  list: [
    {
      urlPattern: ["/(index\\.php|torrents-today\\.php|torrents-search\\.php)"],
    },
  ],

  detail: {
    urlPattern: ["/torrents-details\\.php"],
    selectors: {
      id: {
        selector: "a[href*='download.php?id=']",
        attr: "href",
        filters: [{ name: "querystring", args: ["id"] }],
      },
      link: {
        selector: "a[href*='download.php?id=']",
        attr: "href",
      },
      size: {
        selector: "td[align='left']:contains('Total Size:') + td",
        filters: [{ name: "parseSize" }],
      },
    },
  },

  userInfo: {
    pickLast: ["name", "joinTime"],
    process: [
      {
        requestConfig: { url: "/index.php", responseType: "document" },
        fields: ["name", "messageCount", "uploaded", "downloaded", "ratio", "levelName"],
      },
      {
        requestConfig: { url: "/account.php", responseType: "document" },
        fields: ["joinTime", "seeding", "seedingSize"],
      },
    ],
    selectors: {
      // /index.php —— 侧栏资料块
      name: {
        selector: "#main > table .myBlock-caption:first",
      },
      messageCount: {
        selector: "a[href*='/forum/private.php']",
        filters: [{ name: "parseNumber" }],
      },
      uploaded: {
        selector: ".myBlock-content td:contains('Uploaded:') + td",
        filters: [{ name: "parseSize" }],
      },
      downloaded: {
        selector: ".myBlock-content td:contains('Downloaded:') + td",
        filters: [{ name: "parseSize" }],
      },
      ratio: {
        selector: ".myBlock-content td:contains('Ratio:') + td",
        filters: [{ name: "parseNumber" }],
      },
      levelName: {
        selector: ".myBlock-content td:contains('Class:') + td",
      },
      // /account.php
      joinTime: {
        selector: "td.prof-lbl:contains('Joined:') + td",
        filters: [{ name: "parseTime" }],
      },
      seeding: {
        selector: "b:contains('Currently seeding')",
        filters: [{ name: "parseNumber" }],
      },
      seedingSize: {
        selector: ":self",
        elementProcess: (element: any) => {
          if (!(element instanceof Document)) return 0;
          const tds = Sizzle(
            "b:contains('Currently seeding') + br + table tr:not(:first-child) > td:nth-child(4)",
            element,
          );
          return tds.reduce((sum: number, td: any) => sum + parseSizeString((td.textContent || "").trim()), 0);
        },
      },
    },
  },

  levelRequirements: [
    {
      id: 1,
      name: "Restricted",
      privilege:
        "Restricted user (usually because they caused trouble for others); cannot upload torrents; can download torrents; ratio affects availability of new torrents.",
    },
    {
      id: 2,
      name: "Member",
      privilege: "Can download, upload torrents; ratio affects availability of new torrents.",
    },
    {
      id: 3,
      name: "Sharer",
      privilege:
        "User who seeds at least 50 torrents for more than 20 hours a week; can download, upload torrents; can make reseed requests; ratio has no effect on availability of new torrents; latest comments table shows on main page.",
    },
    {
      id: 4,
      name: "Distributor",
      privilege:
        "User who seeds 1000+ torrents for more than 20 hours a week and has a high ratio; can download, upload torrents; can make reseed requests; ratio has no effect on availability of new torrents; latest comments table shows on main page; can view peers on torrents; can view user list of who completed downloading a torrent.",
    },
    {
      id: 5,
      name: "Uploader",
      privilege:
        "User who uploads new content to the site on a regular basis; can download, upload torrents; can make reseed requests; ratio has no effect on availability of new torrents; latest comments table shows on main page; can view peers on torrents; can view user list of who completed downloading a torrent; can set torrents they upload to freeleech; can view list of top downloaders of their uploads; can donate upload credit to other users.",
    },
  ],
};

export default class JPTVTS extends PrivateSite {}

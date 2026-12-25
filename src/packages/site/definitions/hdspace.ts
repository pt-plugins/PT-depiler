/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/hdspace.yml
 */
import type { ISiteMetadata } from "../types.ts";
import { set } from "es-toolkit/compat";
import { buildCategoryOptionsFromDict, parseSizeString } from "../utils.ts";
import type { TQueryFilter } from "../utils.ts";

const categoryMap: Record<number, string> = {
  15: "Movie / Blu-ray",
  40: "Movie / Remux",
  18: "Movie / 720p",
  19: "Movie / 1080p",
  46: "Movie / 2160p",
  21: "TV Show / 720p HDTV",
  22: "TV Show / 1080p HDTV",
  45: "TV Show / 2160p HDTV",
  24: "Documentary / 720p",
  25: "Documentary / 1080p",
  47: "Documentary / 2160p",
  27: "Animation / 720p",
  28: "Animation / 1080p",
  48: "Animation / 2160p",
  30: "Music / HQ Audio",
  31: "Music / Videos",
  33: "XXX / 720p",
  34: "XXX / 1080p",
  49: "XXX / 2160p",
  36: "Trailers",
  37: "Software",
  38: "Others",
  41: "Movie / 4K UHD",
};

const statsFilter = (query?: string) => {
  if (!query || query.startsWith("--")) return 0;
  return Number(query);
};

const timeFilterWithDay = (query: string) => {
  // Today at 09:17:08
  // Yesterday at 17:11:03
  const currentDate = new Date();
  const dateParts = query.trim().split("at");
  if (dateParts.length < 2) return null;
  if (dateParts[0].trim() === "Yesterday") {
    currentDate.setDate(currentDate.getDate() - 1);
  }
  currentDate.setHours(...(dateParts[1].trim().split(":").map(Number) as [number, number, number]));
  return currentDate.getTime();
};
const timeFilterWithoutDay = { name: "parseTime", args: ["MMMM dd, yyyy,\u00A0HH:mm:ss"] } satisfies TQueryFilter;

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "hdspace",
  name: "HD-Space",
  aka: ["HD-S"],
  description: "HD-Space (HDS) is a Private Torrent Tracker for HD MOVIES / TV",
  tags: ["影视"],
  timezoneOffset: "+0000",

  type: "private",
  schema: "XBTIT",

  urls: ["uggcf://uq-fcnpr.bet/"],

  category: [
    {
      name: "类别",
      key: "category",
      options: buildCategoryOptionsFromDict(categoryMap),
      cross: { mode: "custom" },
      generateRequestConfig: (selectedOptions) => {
        const params = { category: "" };
        params.category = (selectedOptions as string[] | number[]).join(";");
        return { requestConfig: { params } };
      },
    },
    {
      name: "种子状态",
      key: "active",
      options: [
        { name: "活种", value: 1 },
        { name: "死种", value: 2 },
      ],
    },
  ],

  search: {
    keywordPath: "params.search",
    requestConfig: {
      url: "/index.php",
      responseType: "document",
      params: {
        page: "torrents",
        options: 0,
        active: 0,
        order: "created",
        by: "desc",
      },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ keywords, searchEntry, requestConfig }) => {
          set(requestConfig!, searchEntry!.keywordPath!, keywords?.replace("tt", ""));
          requestConfig!.params!.options = 2;
          return requestConfig!;
        },
      },
    },
    selectors: {
      // 2026-12-17 Jackett 更新（https://github.com/Jackett/Jackett/commit/b146ae54c65ca48671609ffec2c5638e2712a60a ）：
      // 列表页改版为 `table.tl-list`（旧版是 `table.lista[width="100%"] > tbody > style ~ tr`，已是旧模板）。
      // 同日再更新（https://github.com/Jackett/Jackett/commit/d4b96fa1a7c99a7626867b27acefdb1e2d8beb96 ）：
      // 行选择器加 `:not(:first-child)` 跳过表头行；字段改按 `td.tl-date` / `td.tl-size` / `td.tl-s` /
      // `td.tl-l` / `td.tl-dim` / `td.tl-name span` 一套 class 取值，不再依赖列序号。
      rows: {
        selector: "table.tl-list > tbody > tr:not(:first-child), table.lista.tl-list > tbody > tr:not(:first-child)",
      },
      category: {
        selector: "td a[href^='index.php?page=torrents&category=']",
        attr: "href",
        filters: [{ name: "querystring", args: ["category"] }, (catId: number) => categoryMap[catId]],
      },
      title: { selector: "td a[href^='index.php?page=torrent-details']" },
      url: { selector: "td a[href^='index.php?page=torrent-details']", attr: "href" },
      link: { selector: "a[href^='download.php?id=']", attr: "href" },
      // 改版后第 5 列是 `16/12/2026<br>09:39`（单一格式，站点时间 GMT，见 timezoneOffset "+0000"）。
      // 这里把它归一成 yyyy-MM-dd HH:mm:ss 交给基类按 timezoneOffset 换算。
      time: {
        selector: "td.tl-date",
        filters: [
          (raw: string): string | undefined => {
            const m = /(\d{2})\/(\d{2})\/(\d{4})\s*(\d{2}):(\d{2})/.exec(String(raw ?? ""));
            return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}:${m[5]}:00` : undefined;
          },
        ],
      },
      size: { selector: "td.tl-size", filters: [{ name: "parseSize" }] },
      seeders: { selector: "td.tl-s" },
      leechers: { selector: "td.tl-l" },
      completed: { selector: "td.tl-dim", filters: [statsFilter] },
      comments: { selector: "td:nth-child(3)", filters: [statsFilter] },
      subTitle: {
        selector: "td.tl-name span",
        elementProcess: (el: HTMLElement) => {
          const cloneEl = el.cloneNode(true) as HTMLElement;
          cloneEl.querySelectorAll("a").forEach((child) => {
            child.remove();
          });
          return cloneEl.innerText.trim();
        },
      },
      tags: [
        {
          name: "Free",
          selector: "img[src*='gold.png']",
        },
        {
          name: "50%",
          selector: "img[src*='silver.png']",
        },
        {
          name: "Internal",
          selector: "img[src*='internal.png']",
          color: "red",
        },
      ],

      ext_imdb: {
        selector: "td a[href*='imdb.com/title/tt']",
        attr: "href",
        filters: [{ name: "extImdbId" }],
      },
    },
  },

  list: [
    {
      urlPattern: ["/index\\.php\\?page\\=torrents"],
    },
  ],

  detail: {
    urlPattern: ["/index\\.php\\?page\\=torrent-details"],
    selectors: {
      title: { selector: "a[href^='download.php?id=']", filters: [{ name: "trim" }] },
      link: { selector: "a[href^='download.php?id=']", attr: "href" },
    },
  },

  userInfo: {
    pickLast: ["id", "name", "joinTime"],
    process: [
      {
        requestConfig: { url: "/index.php", responseType: "document" },
        selectors: {
          id: {
            selector: "a.hds-me",
            attr: "href",
            filters: [{ name: "querystring", args: ["uid"] }],
          },
          name: { selector: "a.hds-me span" },
          messageCount: {
            selector: ["a[href*='do=pm']"],
            filters: [{ name: "parseNumber" }],
          },
          uploaded: {
            selector: ".hds-ut-st span:contains('UP:') > b",
            filters: [{ name: "parseSize" }],
          },
          downloaded: {
            selector: ".hds-ut-st span:contains('DL:') > b",
            filters: [{ name: "parseSize" }],
          },
          ratio: { selector: ".hds-ut-st span:contains('Ratio:') > b", filters: [{ name: "parseNumber" }] },
          levelName: { selector: ".hds-rank b" },
          bonus: {
            selector: ".hds-ut-st a[href*='module=seedbonus'] > b",
            filters: [{ name: "parseNumber" }],
          },
          seeding: { selector: 'span.hds-pill-up[title="Seeding"]', filters: [{ name: "parseNumber" }] },
        },
      },
      {
        requestConfig: {
          url: "/index.php",
          responseType: "document",
          params: { page: "usercp" },
        },
        assertion: { id: "params.uid" },
        selectors: {
          joinTime: {
            selector: "div.ud-line:has(span:contains('Joined on')) > div",
            filters: [timeFilterWithoutDay],
          },
          lastAccessAt: {
            selector: [
              "div.ud-line:has(span:contains('Last access')) > div:contains(' at')",
              "div.ud-line:has(span:contains('Last access')) > div",
            ],
            switchFilters: {
              "div.ud-line:has(span:contains('Last access')) > div:contains(' at')": [timeFilterWithDay],
              "div.ud-line:has(span:contains('Last access')) > div": [timeFilterWithoutDay],
            },
          },
          seedingSize: {
            selector: ":self",
            elementProcess: (doc: Document) => {
              for (const box of Array.from(doc.querySelectorAll("div.ud-table"))) {
                if (box.querySelector(".dn-h2")?.textContent?.trim() !== "Active Torrents") continue;
                return Array.from(box.querySelectorAll("table tbody > tr"))
                  .slice(1)
                  .reduce((total, row) => {
                    const size = row.querySelector("td:nth-child(2)")?.textContent?.trim();
                    return total + (size ? parseSizeString(size) : 0);
                  }, 0);
              }
              return 0;
            },
          },
        },
      },
      {
        requestConfig: {
          url: "/index.php",
          responseType: "document",
          params: { page: "modules", module: "seedbonus" },
        },
        selectors: {
          bonusPerHour: {
            selector: "div:contains('points per hour')",
            filters: [
              (query: string) => {
                const match = String(query ?? "")
                  .replace(/,/g, "")
                  .match(/earning\s+([\d.]+)\s+points?\s+per hour/i);
                return match ? parseFloat(match[1]) : 0;
              },
            ],
          },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 1,
      name: "Members",
      privilege: "Have access to Torrents, Seed Bonus, Upload, Helpdesk, Lottery pages.",
    },
    {
      id: 2,
      name: "HD Spacer",
      uploaded: "100GB",
      ratio: 1.05,
      privilege: "Have access to BlackJack, Expected, Catalog, Games pages.",
    },
    {
      id: 3,
      name: "HD Astronaut",
      uploaded: "500GB",
      ratio: 2.25,
      privilege: "Have access to HD Spacer extras and Top 10, Members, Requests, Episode pages.",
    },
    {
      id: 4,
      name: "HD Alien",
      uploaded: "2TB",
      ratio: 4.25,
      privilege: "Same access like HD Astronaut.",
    },
    {
      id: 5,
      name: "HD Internal",
      privilege: "Same access like HD Alien. Plus Golden Status for the uploaded torrents.",
    },
    {
      id: 6,
      name: "VIP",
      groupType: "vip",
      nameAka: ["V.I.P."],
      privilege: "Same access like HD Astronaut, immune to automatic demotion, automated HnR warnings and ratio watch.",
    },
    {
      id: 7,
      name: "Uploader",
      groupType: "manager",
      uploads: 20,
      privilege: "Access to HD Spacer and HD Astronaut extras. May upload and download any torrents.",
    },
    {
      id: 8,
      name: "Elite Uploader",
      groupType: "manager",
      uploaded: "20TB",
      ratio: 7,
      uploads: 100,
      privilege: "Same access like Uploader.",
    },
  ],
};

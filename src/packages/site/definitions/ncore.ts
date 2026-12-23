/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/ncore.yml
 * @PDSDefinitions https://github.com/mantou568/pre-dessert-sites/blob/main/site_config/sites/ncore.json
 */
import type { ISiteMetadata } from "../types";
import { buildCategoryOptionsFromDict } from "../utils.ts";
import { parseTimeToLiveToDate, parseTimeWithZone } from "../utils/datetime.ts";

// 取自 Jackett ncore.yml 的 categorymappings（tipus 为站内分类代码）
const categoryMap: Record<string, string> = {
  ebook: "E-book/Eng",
  ebook_hun: "E-book/Hun",
  console: "Játék/Console",
  game_iso: "Játék/ISO",
  game_rip: "Játék/Rip",
  xvid_hun: "Film/SD/Hun",
  xvid: "Film/SD/Eng",
  dvd_hun: "Film/DVD/Hun",
  dvd: "Film/DVD/Eng",
  dvd9_hun: "Film/Dvd9/Hun",
  dvd9: "Film/Dvd9/Eng",
  hd_hun: "Film/HD/Hun",
  hd: "Film/HD/Eng",
  xvidser: "Sorozat/SD/Eng",
  xvidser_hun: "Sorozat/SD/Hun",
  dvdser: "Sorozat/DVDR/Eng",
  dvdser_hun: "Sorozat/DVDR/Hun",
  hdser: "Sorozat/HD/Eng",
  hdser_hun: "Sorozat/HD/Hun",
  mp3_hun: "Zene/MP3/Hun",
  mp3: "Zene/MP3/Eng",
  lossless_hun: "Zene/Lossless/Hun",
  lossless: "Zene/Lossless/Eng",
  clip: "Zene/Klip",
  iso: "Win/Program/ISO",
  misc: "Win/Program/Rip",
  mobil: "Win/Program/Rip",
  xxx_xvid: "XXX/Film/SD",
  xxx_dvd: "XXX/DVDR",
  xxx_hd: "XXX/HD",
  xxx_imageset: "XXX/Kép",
};

export const siteMetadata: ISiteMetadata = {
  id: "ncore",
  version: 1,
  lang: "hu-HU",
  name: "nCore",
  tags: ["匈牙利"],
  collaborator: ["haowenwu"],
  type: "private",
  urls: ["uggcf://apber.ceb/"],

  category: [
    {
      name: "分类",
      key: "kivalasztott_tipus",
      options: buildCategoryOptionsFromDict(categoryMap),
      cross: { mode: "brackets" },
    },
  ],

  search: {
    keywordPath: "params.mire",
    requestConfig: {
      url: "/torrents.php",
      responseType: "document",
      params: {
        miben: "name",
        tipus: "all_own",
        "submit.x": 1,
        "submit.y": 1,
      },
    },
    advanceKeywordParams: {
      imdb: {
        requestConfigTransformer: ({ requestConfig: config }) => {
          if (config?.params?.mire) {
            config.params.mire = String(config.params.mire).replace(/^tt/i, "");
            config.params.miben = "imdb";
          }
          return config!;
        },
      },
    },
    requestConfigTransformer: ({ requestConfig }) => {
      const selected = requestConfig?.params?.kivalasztott_tipus;
      if (Array.isArray(selected) ? selected.length > 0 : !!selected) {
        requestConfig!.params.tipus = "kivalasztottak_kozott";
      }
      return requestConfig!;
    },
    selectors: {
      rows: { selector: ".box_torrent_all .box_torrent" },
      category: {
        selector: ".box_alap_img > a",
        attr: "href",
        filters: [{ name: "querystring", args: ["tipus"] }, (cat: string) => categoryMap[cat] ?? cat],
      },
      title: {
        selector: 'div[class^="torrent_txt"] > a',
        elementProcess: (el: HTMLElement) => {
          const rawTitle = el.getAttribute("title") ?? el.textContent ?? "";
          const href = el.closest(".box_torrent")?.querySelector(".box_alap_img > a")?.getAttribute("href") ?? "";
          const cat = href.match(/[?&]tipus=([^&]+)/)?.[1] ?? "";
          return /^(xvid|dvd|dvd9|hd|xvidser|dvdser|hdser)_hun$/.test(cat) ? `${rawTitle} HUN` : rawTitle;
        },
      },
      id: {
        selector: 'div[class^="torrent_txt"] > a',
        attr: "href",
        filters: [(href: string) => href.match(/[?&]id=(\d+)/)?.[1] ?? ""],
      },
      url: { selector: 'div[class^="torrent_txt"] > a', attr: "href" },
      // Jackett 将 details 链接转为 ajax.php?action=torrent_drop 作为下载地址
      link: {
        selector: 'div[class^="torrent_txt"] > a',
        attr: "href",
        filters: [{ name: "replace", args: ["torrents.php?action=details", "ajax.php?action=torrent_drop"] }],
      },
      size: { selector: "div.box_meret2", filters: [{ name: "parseSize" }] },
      seeders: { selector: "div.box_s2", filters: [{ name: "parseNumber" }] },
      leechers: { selector: "div.box_l2", filters: [{ name: "parseNumber" }] },
      time: {
        selector: "div.box_feltoltve2",
        filters: [
          (raw: string) => {
            const m = /(\d{4}-\d{2}-\d{2})\s*(\d{1,2}:\d{2}:\d{2})/.exec(String(raw ?? ""));
            // Jackett 按 EET（+02:00）解析日期
            return m ? parseTimeWithZone(`${m[1]} ${m[2]}`, "+0200") : raw;
          },
        ],
      },
      ext_imdb: {
        selector: 'a[href*="imdb.com/title/tt"]',
        attr: "href",
        filters: [{ name: "replace", args: ["https://dereferer.link/?", ""] }, { name: "extImdbId" }],
      },
    },
  },

  userInfo: {
    pickLast: ["id"],

    process: [
      {
        requestConfig: { url: "/profile.php" },
        selectors: {
          id: {
            selector: "input[data-uid]",
            attr: "data-uid",
          },
          name: {
            selector: "#profil_nev > span",
          },
          levelName: {
            selector: "#profil_rang > nobr",
            filters: [{ name: "replace", args: ["/()/", ""] }],
          },
          joinTime: {
            selector: ["div.userbox_tartalom_mini:nth-child(2) > div:nth-child(2) span"],
            attr: "title",
            filters: [{ name: "parseTime" }],
          },
          lastAccessAt: {
            selector: ["#profil_left .userbox_tartalom_mini > div:nth-child(4) span"],
            filters: [
              (query: string) => {
                const text = String(query).trim();
                if (/épp itt van/i.test(text)) return Date.now();
                const normalized = text
                  .replace(/(\d+)\s*éve?/gi, "$1 years")
                  .replace(/(\d+)\s*hete?/gi, "$1 weeks")
                  .replace(/(\d+)\s*napja?/gi, "$1 days")
                  .replace(/(\d+)\s*órája?/gi, "$1 hours")
                  .replace(/(\d+)\s*perce?/gi, "$1 minutes");
                return parseTimeToLiveToDate(normalized);
              },
            ],
          },
          uploaded: {
            selector: ["div.userbox_tartalom_mini:nth-child(2) > div:nth-child(8) span"],
            filters: [{ name: "parseSize" }],
          },
          bonus: {
            selector: ["div.userbox_tartalom_mini:nth-child(2) > div:nth-child(10)"],
            filters: [{ name: "parseNumber" }],
          },
        },
      },
    ],
  },

  levelRequirements: [
    {
      id: 1,
      name: "Felhasználó",
    },
    {
      id: 2,
      name: "Tag",
      interval: "P26W",
      uploaded: "250GB",
    },
    {
      id: 3,
      name: "Elite",
      interval: "P52W",
      uploaded: "1TB",
    },
    {
      id: 4,
      name: "Legend",
      interval: "P52W",
      uploaded: "1TB",
    },
    {
      id: 5,
      name: "VAGY",
      uploaded: "10TB",
    },
  ],
};

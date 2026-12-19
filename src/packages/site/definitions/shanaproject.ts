/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Definitions/shanaproject.yml
 */
import { type ISiteMetadata } from "../types";

const monthMap: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/**
 * 站点发布日期（GMT）形如：
 *   "Oct. 8, 2026, 10:29 a.m." / "May 8, 2022, 6 a.m." / "Sept. 14, 2026, midnight" / "..., noon"
 * 直接返回时间戳，既避免依赖运行主机时区，也保证取不到日期时不会让整页解析抛错。
 */
function parseReleaseDate(raw: string): number {
  const matched = /^([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4}),\s*(.+)$/.exec(String(raw).trim());
  const month = matched ? monthMap[matched[1].slice(0, 3)] : undefined;
  if (!matched || month === undefined) {
    return 0;
  }

  const [, , day, year, rawTime] = matched;
  const time = rawTime.trim().toLowerCase().replace(/\./g, "");
  let hours = 0;
  let minutes = 0;

  if (time === "noon") {
    hours = 12;
  } else if (time !== "midnight") {
    const matchedTime = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/.exec(time);
    if (!matchedTime) {
      return 0;
    }
    hours = +matchedTime[1] % 12;
    minutes = +(matchedTime[2] ?? 0);
    if (matchedTime[3] === "pm") {
      hours += 12;
    }
  }

  return Date.UTC(+year, month, +day, hours, minutes);
}

export const siteMetadata: ISiteMetadata = {
  version: 1,
  lang: "en-US",
  id: "shanaproject",
  name: "Shana Project",
  description: "Shana Project 是一个公开的动漫资源聚合站，收录各字幕组发布的新番剧集与合集",
  tags: ["Anime"],

  type: "public",
  urls: ["https://www.shanaproject.com/"],

  search: {
    keywordPath: "params.title",
    requestConfig: {
      url: "/search/",
      responseType: "document",
      params: { title: "", subber: "", sort: "date", dir: "Descending" },
    },
    selectors: {
      // 2026-12-02 实测改版后 DOM（经 HTTP 代理抓 /search/?title=Kanata 确认）：
      // 每条结果是一个 <div id="rel357360" class="release_block">，列表首个
      // <div class="release_block release_head"> 是表头，需排除。
      // 旧类名 div.grid_12 / release_leftover / release_last 在现页面出现次数均为 0，故不再保留旧选择器。
      rows: { selector: "div.release_block:not(.release_head)" },
      // 发布编号：结果块自身 id 形如 rel357360；折叠按钮上的 data-id 是同一编号，作为兜底
      id: {
        selector: ":self",
        elementProcess: (row: Element): string => {
          const relId = row.getAttribute("id");
          if (relId) {
            return relId.replace(/^rel/, "");
          }
          return row.querySelector("[data-id]")?.getAttribute("data-id") ?? "";
        },
      },
      // 完整原始发布名，位于默认折叠的 release_details 区内（仍存在于 HTML）：
      // "[SubsPlease] Kanata kara - 09v2 (1080p) [591FA0AE].mkv"
      title: {
        selector: "div.release_original_text",
        filters: [
          (q: string) =>
            String(q)
              .replace(/^(\[.*?\]) (.*)$/, "$2 $1")
              .replace(/\.mkv/gi, ""),
        ],
      },
      // 站点没有单条发布的详情页，行内的系列页链接即 Jackett 的 details
      url: { selector: 'a[href^="/series/"]', attr: "href" },
      link: { selector: "a.release_download", attr: "href" },
      // 发布日期在折叠区的 release_20 列表里：<dt>Released</dt><dd>Dec. 1, 2026, 7:27 p.m.</dd>
      time: { selector: "div.release_20:contains('Released') dd", text: 0, filters: [parseReleaseDate] },
      size: { selector: "div.release_size", filters: [{ name: "parseSize" }] },
      // 站点不提供做种/下载人数（Jackett 在此硬编码 1/1），故留空
      category: { text: "Anime" },
    },
  },

  list: [
    {
      urlPattern: ["/search/"],
      selectors: {
        keywords: { selector: 'input[name="title"]', attr: "value" },
      },
    },
  ],
};

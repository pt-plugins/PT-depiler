import type { AxiosResponse } from "axios";

import { GazelleBase, SchemaMetadata as GazelleHtmlSchemaMetadata } from "./Gazelle";
import { parseTimeWithZone, extractContent } from "../utils";
import {
  type TSchemaMetadata,
  EResultParseStatus,
  type IUserInfo,
  type ITorrent,
  type ISearchInput,
  NeedLoginError,
} from "../types";

/**
 * @refs: https://github.com/WhatCD/Gazelle/blob/63b337026d49b5cf63ce4be20fdabdc880112fa3/sections/ajax/index.php#L16
 */
type apiType =
  | "upload_section"
  | "preview"
  | "torrent_info"
  | "stats"
  | "checkprivate"
  | "torrent"
  | "torrentgroup"
  | "torrentgroupalbumart"
  | "tcomments"
  | "user"
  | "forum"
  | "top10"
  | "browse"
  | "usersearch"
  | "requests"
  | "artist"
  | "inbox"
  | "subscriptions"
  | "index"
  | "bookmarks"
  | "announcements"
  | "notifications"
  | "request"
  | "loadavg"
  | "better"
  | "password_validate"
  | "similar_artists"
  | "userhistory"
  | "votefavorite"
  | "wiki"
  | "send_recommendation"
  | "get_friends"
  | "news_ajax"
  | "community_stats"
  | "user_recents"
  | "collage"
  | "raw_bbcode"
  | "get_user_notifications"
  | "clear_user_notification"
  | "pushbullet_devices";

/**
 * @refs: https://github.com/WhatCD/Gazelle/blob/63b337026d49b5cf63ce4be20fdabdc880112fa3/classes/util.php#L167-L187
 */
export interface jsonResponse {
  status: "success" | "failure" | "error";
  response: any;
  error?: string;
}

/**
 * @refs: https://github.com/WhatCD/Gazelle/blob/63b337026d49b5cf63ce4be20fdabdc880112fa3/sections/ajax/info.php#L96-L115
 */
export interface infoJsonResponse extends jsonResponse {
  response: {
    username: string;
    id: number;
    authkey: string;
    passkey: string;
    notifications: {
      messages: number;
      notifications: number;
      newAnnouncement: boolean;
      newBlog: boolean;
      newSubscriptions: boolean;
    };
    userstats: {
      uploaded: number;
      downloaded: number;
      ratio: number;
      requiredratio: number;
      class: string;
    };
  };
}

/**
 * @refs: https://github.com/WhatCD/Gazelle/blob/63b337026d49b5cf63ce4be20fdabdc880112fa3/sections/ajax/browse.php
 */
export interface baseBrowseResult {
  groupId: number;
  groupName: string;
  tags: string[];
  groupTime: string;
}

export interface partTorrent {
  torrentId: number;
  fileCount: number;
  size: number;
  snatches: number;
  seeders: number;
  leechers: number;
  isFreeleech: boolean;
  isNeutralLeech: boolean;
  isPersonalFreeleech: boolean;
  canUseToken: boolean;
  hasSnatched: boolean;
}

export interface groupTorrent extends partTorrent {
  editionId: number;
  artists: { id: number; name: string; aliasid: number }[];
  remastered: boolean;
  remasterYear: number;
  remasterCatalogueNumber: string;
  remasterTitle: string;
  media: string;
  encoding: string;
  format: string;
  hasLog: boolean;
  logScore: number;
  hasCue: boolean;
  scene: boolean;
  vanityHouse: boolean;
  time: string;
}

export interface groupBrowseResult extends baseBrowseResult {
  artist: string;
  cover: string;
  bookmarked: boolean;
  vanityHouse: boolean;
  groupYear: number;
  releaseType: string | null;
  maxSize: number;
  totalSnatched: number;
  totalSeeders: number;
  totalLeechers: number;
  torrents: groupTorrent[];
}

export interface torrentBrowseResult extends baseBrowseResult, partTorrent {
  category: string;
}

/**
 * @refs: https://github.com/WhatCD/Gazelle/blob/63b337026d49b5cf63ce4be20fdabdc880112fa3/sections/ajax/browse.php
 */
export interface browseJsonResponse extends jsonResponse {
  response: {
    currentPage: number;
    pages: number;
    results: (groupBrowseResult | torrentBrowseResult)[];
  };
}

export interface userJsonResponse extends jsonResponse {
  response: {
    username: string;
    avatar: string;
    isFriend: boolean;
    profileText: string;
    stats: {
      joinedDate: string;
      lastAccess: string;
      uploaded: number;
      downloaded: number;
      ratio: string;
      requiredRatio: number;
      bonusPoints: number | null;
      bonusPointsPerHour: number | null;
      bonusSeedingPointsPerHour: number | null;
      seedingSize: number | null;
    };
    ranks: {
      uploaded: number;
      downloaded: number;
      uploads: number;
      requests: number;
      bounty: number;
      posts: number;
      artists: number;
      overall: number;
    };
    personal: {
      class: string;
      paranoia: number;
      paranoiaText: "Off" | "Very Low" | "Low" | "High" | "Very high";
      donor: boolean;
      warned: boolean;
      enabled: boolean;
      passkey: string;
    };
    community: {
      posts: number;
      torrentComments: number | null;
      artistComments: number | null;
      collageComments: number | null;
      requestComments: number | null;
      collagesStarted: number | null;
      collagesContrib: number | null;
      requestsFilled: number | null;
      bountyEarned: number | null;
      requestsVoted: number | null;
      bountySpent: number | null;
      perfectFlacs: number | null;
      uploaded: number | null;
      groups: number | null;
      seeding: number | null;
      leeching: number | null;
      snatched: number | null;
      invited: number | null;
      artistsAdded: number | null;
    };
  };
}

/** 本引擎一定会提供的键；列出来之后消费方读它们不必再写非空断言 */
type TMetadataKeys = "version" | "search" | "list" | "userInfo";

export const SchemaMetadata: TSchemaMetadata<TMetadataKeys> = {
  version: 0,
  search: {
    keywordPath: "params.searchstr",
    requestConfig: {
      url: "/ajax.php",
      responseType: "json",
      params: {
        action: "browse",
      },
    },
  },
  // 网页端列表（含 /torrents.php?type=seeding|leeching|snatched|uploaded&userid=...、合集、艺人、收藏、Top10）
  // 复用标准 Gazelle 的 HTML 选择器；mergeSearchSelectors: false 避免混入 JSON 搜索配置
  list: GazelleHtmlSchemaMetadata.list.map((item) => ({
    ...item,
    mergeSearchSelectors: false,
    selectors: {
      ...GazelleHtmlSchemaMetadata.search.selectors,
      ...item.selectors,
    },
  })),
  userInfo: {
    selectors: {
      // "/ajax.php?action=index"
      id: {
        selector: ["response.id"],
      },
      name: {
        selector: ["response.username"],
      },
      messageCount: {
        selector: ["response.notifications.messages"],
      },
      uploaded: {
        selector: ["response.userstats.uploaded"],
      },
      downloaded: {
        selector: ["response.userstats.downloaded"],
      },
      ratio: {
        selector: ["response.userstats.ratio"],
      },
      levelName: {
        selector: ["response.userstats.class"],
      },
      bonus: {
        selector: ["response.userstats.bonusPoints"],
      },
      bonusPerHour: {
        selector: ["response.userstats.bonusPointsPerHour", "response.userstats.seedingBonusPointsPerHour"],
      },
      seedingSize: {
        selector: ["response.userstats.seedingSize"], // GazellePW
      },

      // "/ajax.php?action=user&id=$user.id$"
      joinTime: {
        selector: ["response.stats.joinedDate"],
        filters: [{ name: "parseTime" }],
      },
      seeding: {
        selector: ["response.community.seeding"],
      },
      uploads: {
        selector: ["response.community.uploaded"],
      },
      perfectFlacs: {
        selector: ["response.community.perfectFlacs"],
      },
      groups: {
        selector: ["response.community.groups"],
      },
      invited: {
        selector: ["response.community.invited"],
      },
      lastAccessAt: {
        selector: ["response.stats.lastAccess"],
        filters: [{ name: "parseTime" }],
      },
    },
  },
};

export default class GazelleJSONAPI extends GazelleBase {
  private _authKey?: { authkey: string; passkey: string };

  /**
   * 兼容非标准 JSON 信封：多数 Gazelle 为 `{ status, response }`，
   * 但部分分支（如 bemaniso，见 #1225）把状态体放在 `data` 下（错误信息同样在 `data`）。
   * 这里在缺少 `response` 时补一份别名，让下方固定使用 `response.*` 的选择器与解析逻辑继续生效。
   */
  protected fixJsonEnvelope<T>(body: T): T {
    const payload = body as any;
    if (
      payload &&
      typeof payload === "object" &&
      payload.response === undefined &&
      payload.data &&
      typeof payload.data === "object"
    ) {
      payload.response = payload.data;
    }
    return body;
  }

  protected async requestApi<T extends jsonResponse>(
    action: apiType,
    params: { [key: string]: any },
  ): Promise<AxiosResponse<T>> {
    const res = await this.request<T>({
      url: "/ajax.php",
      params: { action, ...params },
    });
    this.fixJsonEnvelope(res.data);
    return res;
  }

  protected async requestApiInfo(): Promise<infoJsonResponse> {
    const { data: apiInfo } = await this.requestApi<infoJsonResponse>("index", {});
    return apiInfo;
  }

  protected async getAuthKey(): Promise<{ authkey: string; passkey: string }> {
    if (!this._authKey) {
      const apiInfo = await this.requestApiInfo();
      this._authKey = {
        authkey: apiInfo.response.authkey,
        passkey: apiInfo.response.passkey,
      };
    }
    return this._authKey;
  }

  protected async transformUnGroupTorrent(group: torrentBrowseResult): Promise<ITorrent> {
    const { authkey, passkey } = await this.getAuthKey();

    const tags: { name: string; color: string }[] = [];
    if (group.isFreeleech || group.isPersonalFreeleech) {
      tags.push({ name: "Free", color: "blue" });
    }
    if (group.isNeutralLeech) {
      tags.push({ name: "Neutral", color: "cyan" });
    }

    return {
      site: this.metadata.id, // 补全种子的 site 属性
      id: group.torrentId,
      title: extractContent(group.groupName),
      subTitle: group.tags.join(", "),
      url: `${this.url}torrents.php?id=${group.groupId}&torrentid=${group.torrentId}`,
      link: `${this.url}torrents.php?action=download&id=${group.torrentId}&authkey=${authkey}&torrent_pass=${passkey}`,
      time: parseTimeWithZone(group.groupTime, this.metadata.timezoneOffset),
      size: group.size,
      author: "",
      seeders: group.seeders,
      leechers: group.leechers,
      completed: group.snatches,
      tags,
      category: group.category,
    } as ITorrent;
  }

  protected async transformGroupTorrent(group: groupBrowseResult, torrent: groupTorrent): Promise<ITorrent> {
    const { authkey, passkey } = await this.getAuthKey();

    const tags: { name: string; color: string }[] = [];
    if (torrent.isFreeleech || torrent.isPersonalFreeleech) {
      tags.push({ name: "Free", color: "blue" });
    }
    if (torrent.isNeutralLeech) {
      tags.push({ name: "Neutral", color: "cyan" });
    }

    const artistField = group.artist ? `${group.artist} - ` : "";
    return {
      site: this.metadata.id, // 补全种子的 site 属性
      id: torrent.torrentId,
      title: `${artistField}${extractContent(group.groupName)} [${group.groupYear}] [${group.releaseType}]`,
      subTitle:
        `${torrent.format} / ${torrent.encoding} / ${torrent.media}` +
        (torrent.hasLog ? ` / Log(${torrent.logScore})` : "") +
        (torrent.hasCue ? " / Cue" : "") +
        (torrent.remastered ? ` / ${torrent.remasterYear}` : "") +
        (torrent.remasterTitle ? ` / ${extractContent(torrent.remasterTitle)}` : "") +
        (torrent.scene ? " / Scene" : ""),
      url: `${this.url}torrents.php?id=${group.groupId}&torrentid=${torrent.torrentId}`,
      link: `${this.url}torrents.php?action=download&id=${torrent.torrentId}&authkey=${authkey}&torrent_pass=${passkey}`,
      time: parseTimeWithZone(torrent.time, this.metadata.timezoneOffset),
      size: torrent.size,
      author: "",
      seeders: torrent.seeders,
      leechers: torrent.leechers,
      completed: torrent.snatches,
      category: group.releaseType || "",
      tags,
      cover: group.cover || undefined,
    } as ITorrent;
  }

  public override async transformSearchPage(
    doc: browseJsonResponse | Document | any,
    searchConfig: ISearchInput,
  ): Promise<ITorrent[]> {
    // 网页端 content-script（如 /torrents.php?type=seeding|leeching|snatched|uploaded）传入 Document，走 HTML 表格解析
    if (doc instanceof Document) {
      return await this.transformHtmlTorrentDocument(doc, searchConfig);
    }

    const torrents: ITorrent[] = [];

    doc = this.fixJsonEnvelope(doc);

    if (doc.status === "success") {
      const rows = doc.response.results;
      for (const group of rows) {
        if ("torrents" in group) {
          // is groupBrowseResult
          for (const rawTorrent of group.torrents) {
            const torrent: ITorrent = await this.transformGroupTorrent(group, rawTorrent);
            torrents.push(torrent);
          }
        } else {
          const torrent: ITorrent = await this.transformUnGroupTorrent(group);
          torrents.push(torrent);
        }
      }
    }

    return torrents;
  }

  public override async getTorrentDownloadLink(torrent: ITorrent): Promise<string> {
    // 种子链接格式是 torrent.php?torrentid=123
    return this.getTorrentDownloadLinkFactory("torrentid")(torrent);
  }

  public override async getUserInfoResult(lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    let flushUserInfo: IUserInfo = {
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
    };

    if (!this.allowQueryUserInfo) {
      flushUserInfo.status = EResultParseStatus.passParse;
      return flushUserInfo;
    }

    try {
      flushUserInfo = { ...flushUserInfo, ...(await this.getUserBaseInfo()) };
      if (flushUserInfo.id) {
        flushUserInfo = {
          ...flushUserInfo,
          ...(await this.getUserExtendInfo(flushUserInfo.id as number)),
        };

        if (!flushUserInfo.seedingSize) {
          flushUserInfo = {
            ...flushUserInfo,
            ...(await this.getSeedingSize(flushUserInfo.id as number)),
          };
        }

        // 部分 Gazelle 分支的 index 不返回 userstats（如 bemaniso，见 #1225），回落到资料页统计块。
        // 仅当统计确实不是数值时才触发（0 是有效值），且兜底失败要保持 index 已取到的数据与状态，
        // 不影响原有站点的结果。
        if (typeof flushUserInfo.uploaded !== "number" || typeof flushUserInfo.downloaded !== "number") {
          try {
            const statsFromHtml: Record<string, any> = {
              ...(await this.getUserStatsFromHtml(flushUserInfo.id as number)),
            };
            for (const [key, value] of Object.entries(statsFromHtml)) {
              if (value === "" || value === undefined) {
                delete statsFromHtml[key];
              }
            }
            flushUserInfo = { ...flushUserInfo, ...statsFromHtml };
          } catch (e) {
            console.debug(`[PTD] site '${this.name}' getUserStatsFromHtml fallback failed:`, e);
          }
        }

        // 清理数据
        flushUserInfo = this.cleanupUserInfo(flushUserInfo);
      }

      if (this.metadata.levelRequirements && flushUserInfo.levelName && typeof flushUserInfo.levelId === "undefined") {
        flushUserInfo.levelId = this.guessUserLevelId(flushUserInfo as IUserInfo);
      }

      flushUserInfo.status = EResultParseStatus.success;
    } catch (error) {
      flushUserInfo.status = EResultParseStatus.parseError;

      if (error instanceof NeedLoginError) {
        flushUserInfo.status = EResultParseStatus.needLogin;
      }
    }

    return flushUserInfo;
  }

  protected async getUserBaseInfo(): Promise<Partial<IUserInfo>> {
    const apiInfo = await this.requestApiInfo();

    return this.getFieldsData(apiInfo, this.metadata.userInfo!.selectors!, [
      "id",
      "name",
      "messageCount",
      "uploaded",
      "downloaded",
      "ratio",
      "levelName",
      "bonus",
      "bonusPerHour",
      "seedingSize",
    ] as (keyof IUserInfo)[]) as Partial<IUserInfo>;
  }

  protected async getUserExtendInfo(userId: number): Promise<Partial<IUserInfo>> {
    await this.sleepAction(this.metadata.userInfo?.requestDelay);

    const { data: apiUser } = await this.requestApi<userJsonResponse>("user", {
      id: userId,
    });

    return this.getFieldsData(apiUser, this.metadata.userInfo!.selectors!, [
      "joinTime",
      "seeding",
      "uploads",
      "perfectFlacs",
      "groups",
      "invited",
      "lastAccessAt",
    ] as (keyof Partial<IUserInfo>)[]) as Partial<IUserInfo>;
  }

  /**
   * 回落到 user.php 资料页的统计块取数据，用于 JSON 接口不提供 userstats 的分支
   * （如 bemaniso，见 #1225）。选择器复用 Gazelle（HTML）引擎的默认统计块规则，
   * 与 GazelleBase.getSeedingSize 的 HTML 回落是同一思路。
   */
  protected async getUserStatsFromHtml(userId: number): Promise<Partial<IUserInfo>> {
    await this.sleepAction(this.metadata.userInfo?.requestDelay);

    const { data: userPage } = await this.request<Document>({
      url: "/user.php",
      params: { id: userId },
      responseType: "document",
    });

    return this.getFieldsData(userPage, GazelleHtmlSchemaMetadata.userInfo!.selectors!, [
      "uploaded",
      "downloaded",
      "ratio",
      "levelName",
    ] as (keyof IUserInfo)[]) as Partial<IUserInfo>;
  }

  protected cleanupUserInfo(flushUserInfo: IUserInfo): IUserInfo {
    // 站点没有积分系统时 API 返回 null（getFieldData 会转为空串），删除字段让前端统一显示为 "-"；
    // 数值 0 是有效积分，需要保留
    if (!flushUserInfo.bonus && flushUserInfo.bonus !== 0) {
      delete flushUserInfo.bonus;
    }
    if (!flushUserInfo.bonusPerHour && flushUserInfo.bonusPerHour !== 0) {
      delete flushUserInfo.bonusPerHour;
    }
    if (!flushUserInfo.perfectFlacs) {
      delete flushUserInfo["perfectFlacs"];
    }

    return flushUserInfo;
  }
}

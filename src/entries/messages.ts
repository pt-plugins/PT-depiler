import { defineExtensionMessaging } from "@webext-core/messaging";
import type {
  IAdvancedSearchRequestConfig,
  ISearchResult,
  ISiteUserConfig,
  ITorrent,
  IUserInfo,
  TSiteID,
  getFaviconMetadata,
} from "@ptd/site";
import type {
  ISocialInformation,
  ISocialRecommendationItem,
  ISocialRecommendationsResult,
  TSupportSocialSite$1,
} from "@ptd/social";
import type {
  IMediaServerId,
  IMediaServerItem,
  IMediaServerLibrary,
  IMediaServerOverview,
  IMediaServerSearchOptions,
  IMediaServerSearchResult,
} from "@ptd/mediaServer";
import type { IBackupData, IBackupFileInfo } from "@ptd/backupServer";
import type {
  CTorrent,
  CTorrentFile,
  CTorrentFileSelection,
  CTorrentPeer,
  CTorrentTracker,
  TorrentClientMetaData,
  TorrentClientStatus,
  TorrentQueueDirection,
  TorrentSpeedLimit,
} from "@ptd/downloader";

// 可序列化的种子信息，用于辅种检测
export interface ITorrentInfoForVerification {
  infoHash: string;
  name: string;
  length: number;
  files: Array<{
    path: string;
    length: number;
  }>;
}

import type { TExtensionStorageKey, IExtensionStorageSchema } from "@/storage.ts";
import {
  ILoggerItem,
  IRestoreOptions,
  ITorrentDownloadMetadata,
  TTorrentDownloadKey,
  IDownloaderMetadata,
  ISearchData,
  TSearchSnapshotKey,
  TBackupFields,
  TTorrentDownloadStatus,
  IDownloadTorrentOption,
  IDownloadTorrentResult,
  AugmentedRequired,
  IKeepUploadTask,
  TKeepUploadTaskKey,
  ITorrentFavoriteItem,
  TTorrentFavoriteKey,
  BridgeStatus,
} from "@/shared/types.ts";

import { isDebug } from "~/helper.ts";

/**
 * content-script 引导的页面判定结果（`matchContentScriptPage` 的返回值）：
 * 命中哪类页面就按哪类挂载，`null` 表示不注入。
 */
export type TContentScriptPageMatch =
  { type: "social"; socialSite: TSupportSocialSite$1 } | { type: "site"; siteId: TSiteID };

type TMessageMap = Record<string, (data: any) => any>;

interface ProtocolMap extends TMessageMap {
  // 1. 与 chrome 相关的功能，需要在 service worker 中注册，主要供 offscreen, options 使用
  ping<T extends any>(data?: T): T extends undefined ? "pong" : T;
  openOptionsPage(url?: string | { path: string; query?: Record<string, any> }): void;

  // 1.1 chrome.downloads
  downloadFile(downloadOptions: chrome.downloads.DownloadOptions): number;

  // 1.2 chrome.storage
  getExtStorage<T extends TExtensionStorageKey>(key: T): IExtensionStorageSchema[T];
  setExtStorage<T extends TExtensionStorageKey>(data: { key: T; value: IExtensionStorageSchema[T] }): void;

  // 1.3 chrome.declarativeNetRequest
  updateDNRSessionRules(data: { rule: chrome.declarativeNetRequest.Rule; extOnly?: boolean }): void;
  removeDNRSessionRuleById(data: chrome.declarativeNetRequest.Rule["id"]): void;

  // 1.4 chrome.alarms
  reDownloadTorrent(data: AugmentedRequired<IDownloadTorrentOption, "downloadId" | "leftInterval">): void;

  // 1.5 chrome.cookies
  getAllCookies(data: chrome.cookies.GetAllDetails): chrome.cookies.Cookie[];
  setCookie(data: chrome.cookies.SetDetails): void;
  getCookie(data: chrome.cookies.CookieDetails): chrome.cookies.Cookie | null;
  removeCookie(data: chrome.cookies.CookieDetails | chrome.cookies.SetDetails): chrome.cookies.CookieDetails;
  checkAndExtendCookies(url: string): void;

  // （原 1.6 `showNotification` 已删除：声明之后从来没有 handler，且已无任何调用方 ——
  //   真正要弹通知的地方直接调 chrome.notifications.create，见 background/utils/contextMenus.ts。
  //   留着一个「声明了但没实现」的协议项，正是 §3.7(1) 那类静默 bug 的温床。）

  // 1.7 chrome.contextMenus
  addContextMenu(data: chrome.contextMenus.CreateProperties): string;
  removeContextMenu(data: string): void;
  clearContextMenus(): void;

  // 1.8 content-script 引导（background/utils/base）
  /**
   * content-script 引导唯一的页面判定：一次消息同时回答「该 URL 属于哪类页面」与「是否注入」。
   *
   * - `{ type: "social", socialSite }`：命中已启用的社交站点，按社交页面挂载
   * - `{ type: "site", siteId }`：命中已添加且未被例外站点规则排除的站点，按站点页面挂载
   * - `null`：不注入（全局关闭 / 未命中所属站点 / 用户单独关闭了该页面类型）
   */
  matchContentScriptPage(url: string): TContentScriptPageMatch | null;

  // 2. 在 offscreen 中注册，涉及页面解析等功能，主要供 options 使用
  logger(data: ILoggerItem): void;
  getLogger(): ILoggerItem[];
  clearLogger(): void;

  // 2.1 站点基础 ( utils/site )
  getSiteUserConfig(data: { siteId: TSiteID; flush?: boolean }): ISiteUserConfig;
  getSiteFavicon(data: { site: TSiteID | getFaviconMetadata; flush?: boolean }): string;
  clearSiteFaviconCache(): void;

  // 2.2 站点搜索、搜索快照 ( utils/search )
  getSiteSearchResult(data: {
    siteId: TSiteID;
    keyword?: string;
    searchEntry?: IAdvancedSearchRequestConfig;
  }): ISearchResult;
  getMediaServerSearchResult(data: {
    mediaServerId: IMediaServerId;
    keywords?: string;
    options?: IMediaServerSearchOptions;
  }): IMediaServerSearchResult;
  /** 调研 B12：详情弹窗按需拉取单条目的完整信息（含 People 等重字段） */
  getMediaServerItemDetail(data: { mediaServerId: IMediaServerId; itemId: string }): IMediaServerItem | null;
  /** 调研 C14 / C20：按需生成媒体库概览（整库遍历与聚合都在 offscreen 里完成，只回传统计结果） */
  getMediaServerOverview(data: { mediaServerId: IMediaServerId; maxItems?: number }): IMediaServerOverview | null;
  /** 调研 C18：继续观看；null 表示该服务器（或该配置）不支持此视图 */
  getMediaServerResumeItems(data: { mediaServerId: IMediaServerId; limit?: number }): IMediaServerItem[] | null;
  /** 调研 C18：收藏（Emby / Jellyfin 的 IsFavorite 过滤，只取电影与剧集）；null 表示不支持 */
  getMediaServerFavoriteItems(data: { mediaServerId: IMediaServerId; limit?: number }): IMediaServerItem[] | null;
  /** 调研 C18：媒体库列表（Emby / Jellyfin 的 Views、Plex 的 library sections）；null 表示不支持 */
  getMediaServerLibraries(data: { mediaServerId: IMediaServerId }): IMediaServerLibrary[] | null;
  getSearchResultSnapshotData(snapshotId: TSearchSnapshotKey): ISearchData;
  saveSearchResultSnapshotData(data: { snapshotId: TSearchSnapshotKey; data: ISearchData }): void;
  removeSearchResultSnapshotData(snapshotId: TSearchSnapshotKey): void;

  // 2.3 下载器、下载历史 ( utils/download )
  getDownloaderConfig(downloaderId: string): IDownloaderMetadata;
  getDownloaderVersion(downloaderId: string): string;
  getDownloaderStatus(downloaderId: string): TorrentClientStatus;
  getTorrentDownloadLink(torrent: ITorrent): string;
  getTorrentInfoForVerification(torrent: ITorrent): ITorrentInfoForVerification;

  getClientTorrents(downloaderId: string): CTorrent[];
  getClientTorrentTrackers(data: { downloaderId: string; torrent: CTorrent }): string[];
  deleteClientTorrent(data: { downloaderId: string; id: any; removeData?: boolean }): boolean;
  pauseClientTorrent(data: { downloaderId: string; id: any }): boolean;
  resumeClientTorrent(data: { downloaderId: string; id: any }): boolean;
  recheckClientTorrent(data: { downloaderId: string; id: any }): boolean;
  moveClientTorrentInQueue(data: { downloaderId: string; id: any; direction: TorrentQueueDirection }): boolean;
  setClientTorrentSpeedLimit(data: { downloaderId: string; id: any; limits: TorrentSpeedLimit }): boolean;
  setClientTorrentLabel(data: { downloaderId: string; id: any; label: string }): boolean;

  // 下载器能力元数据（feature 声明，UI 据此渲染文件/peers/tracker 面板）
  getDownloaderMetaData(downloaderId: string): TorrentClientMetaData | undefined;

  // 文件级 / peers / tracker 管理
  getClientTorrentFiles(data: { downloaderId: string; torrent: CTorrent }): CTorrentFile[];
  setClientTorrentFilePriority(data: {
    downloaderId: string;
    torrent: CTorrent;
    selections: CTorrentFileSelection[];
  }): boolean;
  getClientTorrentPeers(data: { downloaderId: string; torrent: CTorrent }): CTorrentPeer[];
  getClientTorrentTrackersDetail(data: { downloaderId: string; torrent: CTorrent }): CTorrentTracker[];
  addClientTorrentTracker(data: { downloaderId: string; torrent: CTorrent; url: string }): boolean;
  removeClientTorrentTracker(data: { downloaderId: string; torrent: CTorrent; url: string }): boolean;

  downloadTorrent(data: IDownloadTorrentOption): IDownloadTorrentResult;

  getDownloadHistory(): ITorrentDownloadMetadata[];
  getDownloadHistoryById(downloadId: TTorrentDownloadKey): ITorrentDownloadMetadata;
  setDownloadHistoryStatus(data: { downloadId: TTorrentDownloadKey; status: TTorrentDownloadStatus }): void;
  deleteDownloadHistoryById(downloadId: TTorrentDownloadKey): void;
  clearDownloadHistory(): void;

  // 2.4 用户信息 ( utils/userInfo )
  /**
   * 抓取并落盘某站点的用户信息。
   * 后台批量刷新传 `{ siteId, deferHistory: true }`：只更新 `metadata.lastUserInfo`（小对象、UI 立即要用），
   * 历史留到本轮结束由 `setSiteUserInfoHistory` 一次性写入，避免每个站点都整份读写一次 userInfo（#1819）。
   */
  getSiteUserInfoResult(data: TSiteID | { siteId: TSiteID; deferHistory?: boolean }): IUserInfo;
  /** 批量写入本轮成功站点的历史记录：整份 userInfo 只读写一次 */
  setSiteUserInfoHistory(entries: IUserInfo[]): void;
  setSiteLastUserInfo(userInfo: IUserInfo): void;
  cancelUserInfoQueue(): void;
  getSiteUserInfo(siteId: TSiteID): Record<string, IUserInfo>;
  removeSiteUserInfo(data: { siteId: TSiteID; date: string[] }): void;

  // 2.5 社交信息 ( utils/socialInformation )
  getSocialInformation(data: { site: TSupportSocialSite$1; sid: string }): ISocialInformation;
  // 内部消息（service worker → offscreen）：判断 URL 命中的社交站点，供 matchContentScriptPage 复用。
  // 社交站点的正则只存在于 social 包中，而 SW 不能引入该包，所以这一段仍留在 offscreen 判断（见 issue #1467）
  matchSocialPage(url: string): TSupportSocialSite$1 | null;

  getSocialRecommendations(data?: {
    flush?: boolean;
    enrichment?: "all" | "none" | "visible";
  }): ISocialRecommendationsResult;
  getSocialRecommendationItem(data: { item: ISocialRecommendationItem; enrichment?: "all" | "visible" }): {
    item: ISocialRecommendationItem;
  };
  clearSocialInformationCache(): void;

  // 2.6 备份/恢复 ( utils/backup )
  exportBackupData(data: { backupServerId: string | "local"; backupFields: TBackupFields[] }): boolean;
  getBackupHistory(data: string): IBackupFileInfo[];
  deleteBackupHistory(data: { backupServerId: string; path: string }): boolean;
  applyBackupRetention(data: { backupServerId: string; keepFilename?: string }): IBackupFileInfo[];
  restoreBackupData(data: { restoreData: IBackupData; restoreOptions?: IRestoreOptions }): boolean;
  getRemoteBackupData(data: { backupServerId: string; path: string; decryptKey?: string }): IBackupData;

  // 2.7 辅种任务 ( utils/keepUploadTask )
  getKeepUploadTasks(): IKeepUploadTask[];
  getKeepUploadTaskById(taskId: TKeepUploadTaskKey): IKeepUploadTask;
  createKeepUploadTask(task: IKeepUploadTask): void;
  updateKeepUploadTask(task: IKeepUploadTask): void;
  deleteKeepUploadTask(taskId: TKeepUploadTaskKey): void;
  clearKeepUploadTasks(): void;

  // 2.8 种子收藏 ( utils/torrentFavorite )
  getTorrentFavorites(): ITorrentFavoriteItem[];
  createTorrentFavorites(data: { torrents: ITorrent[]; favCategories?: string[]; comment?: string }): number;
  deleteTorrentFavorites(keys: TTorrentFavoriteKey[]): void;

  // 2.9 Lightweight list queries (for CLI discovery)
  getSiteList(): Array<{ id: string; name: string; url: string; offline: boolean }>;
  getDownloaderList(): Array<{ id: string; name: string; type: string; enabled: boolean; address: string }>;

  // 2.10 Native messaging bridge control
  nativeBridgeGetStatus(): BridgeStatus;
  nativeBridgeSetEnabled(data: boolean): BridgeStatus;
  nativeBridgeReconnect(): BridgeStatus;
}

// 全局消息处理函数映射
const messageMaps: Partial<ProtocolMap> = {};

/**
 * 为 sendMessage 和 onMessage 创建一个包装器
 * 如果 sendMessage 和 onMessage 对应的 type 是在同一个 tab 中创建的，则直接调用，不然传递给 chrome.{runtime, tab}.sendMessage
 * 有效避免 chrome 中 background 是 server worker + offscreen, 而 firefox 中是 background script
 * 而导致的 chrome.runtime.sendMessage 无响应的问题
 */
function createMessageWrapper<PM extends ProtocolMap>(original: {
  sendMessage: <K extends keyof PM>(type: K, data: Parameters<PM[K]>[0]) => Promise<ReturnType<PM[K]>>;
  onMessage: <K extends keyof PM>(
    type: K,
    handler: (message: { data: Parameters<PM[K]>[0] }) => void | Promise<ReturnType<PM[K]>>,
  ) => void;
}) {
  // 包装后的 onMessage：将异步处理函数存入 messageMaps
  const wrappedOnMessage = <K extends keyof PM>(
    type: K,
    handler: (message: { data: Parameters<PM[K]>[0] }) => void | Promise<ReturnType<PM[K]>>,
  ) => {
    // @ts-expect-error
    messageMaps[type] = handler;
    original.onMessage(type, handler);
  };

  // 包装后的 sendMessage：优先使用 messageMaps 中的异步处理函数
  const wrappedSendMessage = async <K extends keyof PM>(
    type: K,
    data: Parameters<PM[K]>[0],
  ): Promise<ReturnType<PM[K]>> => {
    // @ts-expect-error
    const localHandler = messageMaps[type] as PM[K] | undefined;

    // 深拷贝数据，避免 Vue 响应式 Proxy 或其他不可序列化对象进入消息链路引发 DataCloneError。
    // 原实现仅对 firefox 生效，Chrome/Edge 下同样存在该问题（见 issue #1431），
    // 故对所有浏览器统一执行深拷贝。
    //
    // ⚠️ onMessage 的**返回值**同样由浏览器序列化（Chrome 用 JSON、Firefox 用 structured clone），
    // 同样不能是响应式 ref / Proxy，否则 Firefox 下回包克隆失败、调用方永远拿不到数据（issue #1716）。
    if (typeof data !== "undefined") {
      data = JSON.parse(JSON.stringify(data));
    }

    if (localHandler) {
      return await localHandler({ data }); // 执行本地异步处理
    }

    return await original.sendMessage(type, data); // 执行远程异步调用
  };

  return {
    sendMessage: wrappedSendMessage,
    onMessage: wrappedOnMessage,
  };
}

export const { sendMessage, onMessage } = createMessageWrapper(
  defineExtensionMessaging<ProtocolMap>({
    logger: __BROWSER__ == "firefox" || isDebug ? console : undefined,
  }),
);

/**
 * 用户信息刷新队列被主动取消（`cancelUserInfoQueue` → p-queue 的 `clear()`）时抛出的稳定错误信息。
 *
 * p-queue 10 起 `clear()` 会以 AbortError 结束被移除的排队任务，但 AbortError 是 DOMException，
 * 经 `sendMessage` 跨上下文序列化后无法可靠识别，因此 offscreen 侧统一归一化成这个信息再抛给调用方。
 */
export const USER_INFO_QUEUE_CANCELLED = "USER_INFO_QUEUE_CANCELLED";

export function isUserInfoQueueCancelledError(error: unknown): boolean {
  return (error as Error | undefined)?.message === USER_INFO_QUEUE_CANCELLED;
}

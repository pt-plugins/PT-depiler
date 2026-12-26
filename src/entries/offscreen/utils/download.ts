import axios, { type AxiosRequestConfig } from "axios";
import { toMerged } from "es-toolkit";
import { isEmpty } from "es-toolkit/compat";

import { stringifyQuery } from "@ptd/utils/url.ts";

import {
  getDownloader,
  getDownloaderMetaData,
  getRemoteTorrentFile,
  type CAddTorrentOptions,
  type CTorrent,
  type CTorrentFile,
  type CTorrentPeer,
  type CTorrentTracker,
  type TorrentClientStatus,
  type TorrentQueueDirection,
  type TorrentSpeedLimit,
} from "@ptd/downloader";
import type { ITorrent } from "@ptd/site";

import { onMessage, sendMessage } from "@/messages.ts";
import type {
  IConfigPiniaStorageSchema,
  ITorrentDownloadMetadata,
  TTorrentDownloadKey,
  IDownloaderMetadata,
  IMetadataPiniaStorageSchema,
  TTorrentDownloadStatus,
  IDownloadTorrentOption,
  IDownloadTorrentResult,
  AugmentedRequired,
} from "@/shared/types.ts";

import { logger } from "./logger.ts";
import { getSiteInstance } from "./site.ts";
import { ptdIndexDb } from "../adapter/indexdb.ts";
import { findSiteIdByHost, getHttpUrlHost, normalizeSiteHost } from "@/shared/utils/siteHost.ts";

type TLocalDownloadOption = AugmentedRequired<IDownloadTorrentOption, "downloadId" | "localDownloadMethod">;
type TRemoteDownloadOption = AugmentedRequired<
  IDownloadTorrentOption,
  "downloadId" | "downloaderId" | "addTorrentOptions"
>;

export async function getDownloaderConfig(downloaderId: string) {
  const metadataStore = (await sendMessage("getExtStorage", "metadata")) as IMetadataPiniaStorageSchema;
  return metadataStore?.downloaders?.[downloaderId] ?? ({} as IDownloaderMetadata);
}

type DownloaderInstance = Awaited<ReturnType<typeof getDownloader>>;

const downloaderInstanceCache = new Map<string, { configKey: string; instance: DownloaderInstance }>();

function getDownloaderConfigKey(config: IDownloaderMetadata): string {
  const { id, type, address, username, password, timeout } = config;
  return JSON.stringify({ id, type, address, username, password, timeout });
}

export async function getDownloaderInstance(downloaderId: string): Promise<DownloaderInstance | null> {
  const downloaderConfig = await getDownloaderConfig(downloaderId);
  if (!downloaderConfig.id) return null;

  const configKey = getDownloaderConfigKey(downloaderConfig);
  const cached = downloaderInstanceCache.get(downloaderId);
  if (cached && cached.configKey === configKey) {
    return cached.instance;
  }

  const instance = await getDownloader(downloaderConfig);
  downloaderInstanceCache.set(downloaderId, { configKey, instance });
  return instance;
}

onMessage("getDownloaderConfig", async ({ data: downloaderId }) => await getDownloaderConfig(downloaderId));

onMessage("getDownloaderList", async () => {
  const metadata = (await sendMessage("getExtStorage", "metadata")) as IMetadataPiniaStorageSchema;
  const downloaders = metadata?.downloaders ?? {};
  return Object.entries(downloaders).map(([id, config]) => ({
    id,
    name: config.name ?? "",
    type: config.type ?? "",
    enabled: config.enabled ?? false,
    address: config.address ?? "",
  }));
});

onMessage("getDownloaderVersion", async ({ data: downloaderId }) => {
  let downloaderVersion = "unknown";

  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    downloaderVersion = await downloaderInstance.getClientVersion();
  }

  return downloaderVersion;
});

onMessage("getDownloaderStatus", async ({ data: downloaderId }) => {
  let downloaderStatus: TorrentClientStatus = { dlSpeed: 0, upSpeed: 0, dlData: 0, upData: 0 };

  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    downloaderStatus = await downloaderInstance.getClientStatus();
  }

  return downloaderStatus;
});

/**
 * A torrent's `site` comes from the caller (including content scripts). For http(s) links,
 * trust the link host rather than the caller-supplied site id so a dropped link can never
 * make one site adapter attach its credentials to another site's URL.
 */
async function resolveDownloadSite<T extends Partial<ITorrent>>(torrent: T): Promise<T> {
  if (!torrent.link) return torrent;

  let linkUrl: URL;
  try {
    linkUrl = new URL(torrent.link);
  } catch {
    // 相对路径仍属于当前站点；协议相对 URL（//host/...）可能指向外站，清空 site。
    return torrent.link.startsWith("//") ? ({ ...torrent, site: "" } as T) : torrent;
  }
  if (linkUrl.protocol !== "http:" && linkUrl.protocol !== "https:") return torrent;
  const linkHost = normalizeSiteHost(linkUrl.host);

  if (torrent.site) {
    try {
      const declaredSite = await getSiteInstance<"public">(torrent.site, { mergeUserConfig: false });
      const declaredHosts = [
        declaredSite.url,
        ...(declaredSite.metadata.urls ?? []),
        ...(declaredSite.metadata.legacyUrls ?? []),
      ]
        .map((url) => getHttpUrlHost(url))
        .filter((host): host is string => !!host);
      if (declaredHosts.includes(linkHost)) return torrent;
    } catch {
      // 无效站点 id 交给下方 host 反查或清空 site。
    }
  }

  const metadataStore = (await sendMessage("getExtStorage", "metadata")) as IMetadataPiniaStorageSchema;
  const mappedSiteId = findSiteIdByHost(metadataStore?.siteHostMap, linkHost);
  if (mappedSiteId) return mappedSiteId === torrent.site ? torrent : ({ ...torrent, site: mappedSiteId } as T);
  return torrent.site ? ({ ...torrent, site: "" } as T) : torrent;
}

export async function getTorrentDownloadLink(torrent: ITorrent) {
  const guardedTorrent = await resolveDownloadSite(torrent);
  if (!guardedTorrent.site) return guardedTorrent.link ?? "";
  const site = await getSiteInstance<"public">(guardedTorrent.site);
  return await site.getTorrentDownloadLink(guardedTorrent);
}

onMessage("getTorrentDownloadLink", async ({ data: torrent }) => await getTorrentDownloadLink(torrent));

export async function getTorrentInfoForVerification(torrent: ITorrent) {
  const guardedTorrent = await resolveDownloadSite(torrent);
  const siteInstance = guardedTorrent.site ? await getSiteInstance<"public">(guardedTorrent.site) : null;
  const downloadUrl = siteInstance
    ? await siteInstance.getTorrentDownloadLink(guardedTorrent)
    : (guardedTorrent.link ?? "");
  if (!downloadUrl) throw new Error("Torrent download link is missing");
  const downloadRequestConfig = siteInstance
    ? await siteInstance.getTorrentDownloadRequestConfig(guardedTorrent)
    : { url: downloadUrl, method: "GET", timeout: 30e3 };
  downloadRequestConfig.url = downloadUrl;
  downloadRequestConfig.responseType = "arraybuffer";

  const parsedTorrent = await getRemoteTorrentFile(downloadRequestConfig);

  // 返回可序列化的种子信息
  return {
    infoHash: (parsedTorrent as unknown as { infoHash: string }).infoHash ?? "",
    name: parsedTorrent.info.name ?? "unknown",
    length: parsedTorrent.info.length ?? 0,
    files: (parsedTorrent.info.files || []).map((f) => ({
      path: f.path,
      length: f.length,
    })),
  };
}

onMessage("getTorrentInfoForVerification", async ({ data: torrent }) => await getTorrentInfoForVerification(torrent));

onMessage("getClientTorrents", async ({ data: downloaderId }) => {
  let downloaderTorrents: CTorrent[] = [];
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    downloaderTorrents = await downloaderInstance.getAllTorrents();
  }
  return downloaderTorrents;
});

onMessage("getClientTorrentTrackers", async ({ data: { downloaderId, torrent } }) => {
  let downloaderTrackers: string[] = [];
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    downloaderTrackers = await downloaderInstance.getTorrentTrackers(torrent);
  }
  return downloaderTrackers;
});

// 下载器能力元数据（feature 声明）
onMessage("getDownloaderMetaData", async ({ data: downloaderId }) => {
  const downloaderConfig = await getDownloaderConfig(downloaderId);
  if (!downloaderConfig.type) {
    return undefined;
  }
  return await getDownloaderMetaData(downloaderConfig.type);
});

// 文件列表
onMessage("getClientTorrentFiles", async ({ data: { downloaderId, torrent } }) => {
  let files: CTorrentFile[] = [];
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    files = await downloaderInstance.getTorrentFiles(torrent);
  }
  return files;
});

// 文件优先级/选择
onMessage("setClientTorrentFilePriority", async ({ data: { downloaderId, torrent, selections } }) => {
  let result = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    result = await downloaderInstance.setTorrentFilePriority(torrent, selections);
  }
  return result;
});

// peer 列表
onMessage("getClientTorrentPeers", async ({ data: { downloaderId, torrent } }) => {
  let peers: CTorrentPeer[] = [];
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    peers = await downloaderInstance.getTorrentPeers(torrent);
  }
  return peers;
});

// tracker 列表（带状态）
onMessage("getClientTorrentTrackersDetail", async ({ data: { downloaderId, torrent } }) => {
  let trackers: CTorrentTracker[] = [];
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    trackers = await downloaderInstance.getTorrentTrackersDetail(torrent);
  }
  return trackers;
});

// 新增 tracker
onMessage("addClientTorrentTracker", async ({ data: { downloaderId, torrent, url } }) => {
  let result = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    result = await downloaderInstance.addTorrentTracker(torrent, url);
  }
  return result;
});

// 删除 tracker
onMessage("removeClientTorrentTracker", async ({ data: { downloaderId, torrent, url } }) => {
  let result = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    result = await downloaderInstance.removeTorrentTracker(torrent, url);
  }
  return result;
});

onMessage("deleteClientTorrent", async ({ data: { downloaderId, id, removeData } }) => {
  let deleteStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    deleteStatus = await downloaderInstance.removeTorrent(id, removeData ?? false);
  }
  return deleteStatus;
});

onMessage("pauseClientTorrent", async ({ data: { downloaderId, id } }) => {
  let pauseStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    pauseStatus = await downloaderInstance.pauseTorrent(id);
  }

  return pauseStatus;
});

onMessage("resumeClientTorrent", async ({ data: { downloaderId, id } }) => {
  let resumeStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    resumeStatus = await downloaderInstance.resumeTorrent(id);
  }

  return resumeStatus;
});

onMessage("recheckClientTorrent", async ({ data: { downloaderId, id } }) => {
  let recheckStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    recheckStatus = await downloaderInstance.recheckTorrent(id);
  }

  return recheckStatus;
});

onMessage("moveClientTorrentInQueue", async ({ data: { downloaderId, id, direction } }) => {
  let moveStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    moveStatus = await downloaderInstance.moveTorrentInQueue(id, direction as TorrentQueueDirection);
  }

  return moveStatus;
});

onMessage("setClientTorrentSpeedLimit", async ({ data: { downloaderId, id, limits } }) => {
  let limitStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    limitStatus = await downloaderInstance.setTorrentSpeedLimit(id, limits as TorrentSpeedLimit);
  }

  return limitStatus;
});

onMessage("setClientTorrentLabel", async ({ data: { downloaderId, id, label } }) => {
  let labelStatus: boolean = false;
  const downloaderInstance = await getDownloaderInstance(downloaderId);
  if (downloaderInstance) {
    labelStatus = await downloaderInstance.setTorrentLabel(id, label);
  }

  return labelStatus;
});

function buildDownloadHistory(downloadOption: IDownloadTorrentOption): ITorrentDownloadMetadata {
  const { torrent = {}, downloaderId = "local" } = downloadOption;
  return {
    ...downloadOption,
    siteId: torrent.site ?? "unknown",
    torrentId: torrent.id ?? "unknown",
    downloaderId,
    title: torrent.title ?? "unknown",
    subTitle: torrent.subTitle,
    url: torrent.url,
    link: torrent.link,
    downloadAt: +Date.now(),
    downloadStatus: "pending",
  } as ITorrentDownloadMetadata;
}

const lastSiteDownloadAt = new Map<string, number>();

async function isAllowedSaveDownloadHistory(): Promise<boolean> {
  const configStoreRaw = (await sendMessage("getExtStorage", "config")) as IConfigPiniaStorageSchema;
  return configStoreRaw?.download?.saveDownloadHistory ?? true;
}

async function downloadTorrent(downloadOption: IDownloadTorrentOption) {
  const configStoreRaw = (await sendMessage("getExtStorage", "config")) as IConfigPiniaStorageSchema;

  // 0. 解析传来的下载参数
  const guardedTorrent = await resolveDownloadSite(downloadOption.torrent);
  if (guardedTorrent !== downloadOption.torrent) {
    downloadOption = { ...downloadOption, torrent: guardedTorrent };
  }
  const { torrent, downloaderId = "local", addTorrentOptions = {} as CAddTorrentOptions } = downloadOption;
  const isDownloadToLocalFile: boolean = downloaderId === "local"; // 如果前端没有传入下载器的id，则认为下载为本地文件

  // 1. 生成下载历史
  let downloadId = downloadOption.downloadId!;
  if (typeof downloadOption.downloadId === "undefined") {
    const downloadHistory = buildDownloadHistory(downloadOption);
    downloadOption.downloadId = downloadId = await setDownloadHistory(downloadHistory);
  }
  logger({ msg: `generate download torrent task #${downloadOption.downloadId}`, data: downloadOption });
  let downloadStatus = await setDownloadStatus(downloadId!, "pending");
  let errorMessage: string | undefined;

  // 2. 构建下载链接的请求配置
  let downloadRequestConfig: AxiosRequestConfig = { url: torrent.link, method: "GET", timeout: 30e3 };
  let siteInstance: Awaited<ReturnType<typeof getSiteInstance<"public">>> | null = null;

  if (torrent.site) {
    // 生成站点，并检查站点下载间隔，如果触及到站点下载间隔，则将下载任务放入到 alarms 中等待
    siteInstance = await getSiteInstance<"public">(torrent.site);

    if (
      siteInstance.downloadInterval > 0 &&
      // 允许本地下载时忽略站点设置中的下载间隔
      !(isDownloadToLocalFile && configStoreRaw?.download?.ignoreSiteDownloadIntervalWhenLocalDownload)
    ) {
      const leftInterval =
        siteInstance.downloadInterval * 1000 - (new Date().getTime() - (lastSiteDownloadAt.get(torrent.site) ?? 0));

      if (leftInterval > 0) {
        logger({ msg: `Site ${torrent.site} download interval not reached, waiting...` });
        sendMessage("reDownloadTorrent", { ...downloadOption, downloadId, leftInterval }).catch(() => {});
        return {
          downloadId,
          downloadStatus: await setDownloadStatus(downloadId, "pending"),
        } as IDownloadTorrentResult;
      }

      lastSiteDownloadAt.set(torrent.site, new Date().getTime());
    }

    // 添加站点配置的上传速度限制
    if (!isDownloadToLocalFile && (siteInstance.userConfig?.uploadSpeedLimit ?? 0) > 0) {
      addTorrentOptions.uploadSpeedLimit = siteInstance.userConfig.uploadSpeedLimit;
    }

    downloadRequestConfig = toMerged(
      downloadRequestConfig,
      await siteInstance.getTorrentDownloadRequestConfig(torrent as ITorrent),
    );
  }
  await patchDownloadHistory(downloadId!, { downloadRequestConfig }).catch(() => {}); // 存储下载请求配置，方便后续调试

  try {
    downloadStatus = await setDownloadStatus(downloadId, "downloading");
    if (isDownloadToLocalFile) {
      // 本地下载
      downloadOption.localDownloadMethod ??= configStoreRaw?.download?.localDownloadMethod ?? "web";
      const localResult = await downloadTorrentToLocalFile(
        downloadOption as TLocalDownloadOption,
        downloadRequestConfig,
      );
      downloadStatus = localResult.downloadStatus;
      errorMessage = localResult.errorMessage;
    } else {
      // 远程推送
      addTorrentOptions.localDownload ??= true; // 默认开启本地中转选项（如果传递进来的没有 localDownload 值的话）
      if (!(configStoreRaw?.download?.allowDirectSendToClient ?? false)) {
        addTorrentOptions.localDownload = true; // 如果不允许直接发送到下载器，则将本地中转选项强行设置为 true
      }
      downloadOption.addTorrentOptions = addTorrentOptions;
      const remoteResult = await downloadTorrentToRemote(
        downloadOption as TRemoteDownloadOption,
        downloadRequestConfig,
      );
      downloadStatus = remoteResult.downloadStatus;
      errorMessage = remoteResult.errorMessage;
    }
  } catch (e) {
    downloadStatus = "failed";
    errorMessage = getErrorMessage(e);
  }

  await setDownloadStatus(downloadId, downloadStatus);
  if (errorMessage) {
    // 将失败原因写入下载历史，方便在下载历史页面定位问题（见 issue #1430）
    await patchDownloadHistory(downloadId, { errorMessage }).catch(() => {
      logger({ msg: `Failed to persist errorMessage for download task #${downloadId}` });
    });
  }
  return { downloadId, downloadStatus, errorMessage } as IDownloadTorrentResult;
}

onMessage("downloadTorrent", async ({ data: downloadOption }) => await downloadTorrent(downloadOption));

async function downloadTorrentToLocalFile(
  downloadOption: TLocalDownloadOption,
  downloadRequestConfig: AxiosRequestConfig,
): Promise<Pick<IDownloadTorrentResult, "downloadStatus" | "errorMessage">> {
  let { torrent, localDownloadMethod = "web", downloadId } = downloadOption;
  let downloadStatus: TTorrentDownloadStatus = "downloading";
  let errorMessage: string | undefined;

  const downloadUri = axios.getUri(downloadRequestConfig); // 组装 baseURL, url, params
  const {
    method: downloadMethod = "GET",
    data: downloadData = {},
    headers: downloadHeaders = {} as Record<string, string>,
  } = downloadRequestConfig;

  // 如果设置为 web 方法，且没有 headers 的情况，直接使用 window.open 方法
  if (localDownloadMethod === "web") {
    if (downloadMethod.toUpperCase() === "GET" && isEmpty(downloadHeaders)) {
      logger({ msg: `Download torrent file with web method: ${downloadUri}` });
      window.open(downloadUri, "_blank");
      return { downloadStatus: await setDownloadStatus(downloadId, "completed"), errorMessage };
    } else {
      localDownloadMethod = "extension"; // 如果是不能直接使用 window.open 方法的情况，直接使用 extension 方法
    }
  }

  // 如果设置为 extension，直接使用 chrome.downloads 方法
  if (localDownloadMethod === "browser" && ["GET", "POST"].includes(downloadMethod.toUpperCase())) {
    try {
      // 将 AxiosRequestConfig 转换为 chrome.downloads.DownloadOptions， 我们在这里只考虑 method, body, headers
      const downloadOptions: chrome.downloads.DownloadOptions = {
        url: downloadUri,
        conflictAction: "uniquify",
        method: downloadMethod.toUpperCase() as "GET" | "POST",
      };

      if (downloadMethod.toUpperCase() === "POST" && !isEmpty(downloadData ?? {})) {
        downloadOptions.body = stringifyQuery(downloadData);
      }

      if (!isEmpty(downloadHeaders)) {
        downloadOptions.headers = Object.entries(downloadHeaders).map(([name, value]) => ({ name, value }));
      }

      logger({ msg: `Download torrent file with browser method: ${downloadUri}`, data: downloadOptions });
      await sendMessage("downloadFile", downloadOptions);
      return { downloadStatus: await setDownloadStatus(downloadId, "completed"), errorMessage };
    } catch {
      localDownloadMethod = "extension"; // 如果下载失败，直接使用 extension 方法（怎么可能？）
    }
  } else {
    localDownloadMethod = "extension"; // 如果还是不能使用的情况（怎么可能？），则直接使用 extension 方法
  }

  // 如果设置为 extension，其次考虑使用 getRemoteTorrentFile 转为 Blob 再调用 chrome.downloads
  if (localDownloadMethod === "extension") {
    try {
      logger({ msg: `Download torrent file with extension method: ${downloadUri}`, data: downloadRequestConfig });

      const torrentInstance = await getRemoteTorrentFile(downloadRequestConfig);
      const torrentUrl = URL.createObjectURL(torrentInstance.metadata.blob());
      let filename = torrentInstance.name;
      if (filename === "1.torrent") {
        // 如果文件名是缺省的 1.torrent，那么使用种子属性中的站点名和标题作为文件名
        filename = `[${torrent.site}] ${torrent.title}.torrent`;
      }

      await sendMessage("downloadFile", { url: torrentUrl, filename, conflictAction: "uniquify" });
      downloadStatus = await setDownloadStatus(downloadId, "completed");
      URL.revokeObjectURL(torrentUrl);
    } catch (e) {
      downloadStatus = await setDownloadStatus(downloadId, "failed");
      errorMessage = getErrorMessage(e);
    }
  }

  return { downloadStatus, errorMessage };
}

async function downloadTorrentToRemote(
  downloadOption: TRemoteDownloadOption,
  downloadRequestConfig: AxiosRequestConfig,
): Promise<Pick<IDownloadTorrentResult, "downloadStatus" | "errorMessage">> {
  const { torrent, downloaderId, addTorrentOptions, downloadId } = downloadOption;
  let downloadStatus: TTorrentDownloadStatus = "failed"; // 远程推送默认失败状态
  let errorMessage: string | undefined;

  const downloaderConfig = await getDownloaderConfig(downloaderId);
  if (downloaderConfig.id && downloaderConfig.enabled) {
    const downloaderInstance = await getDownloaderInstance(downloaderId);
    if (!downloaderInstance) {
      return { downloadStatus, errorMessage: `Downloader not found: ${downloaderId}` };
    }
    if (addTorrentOptions.localDownload) {
      addTorrentOptions.localDownloadOption = downloadRequestConfig;
    }

    const loggerData = { torrent, downloaderId, downloadRequestConfig, addTorrentOptions } as Record<string, any>;
    try {
      logger({ msg: "downloadTorrentToDownloader", data: loggerData });
      const addTorrentResult = await downloaderInstance.addTorrent(downloadRequestConfig.url!, addTorrentOptions);
      loggerData.addTorrentResult = addTorrentResult;
      if (addTorrentResult?.success === true) {
        logger({ msg: "Successfully added torrent to downloader", data: loggerData });
        downloadStatus = "completed";
      } else {
        logger({ msg: "Failed to add torrent to downloader", data: loggerData });
        errorMessage = getErrorMessage(addTorrentResult?.message || "Downloader rejected the torrent");
      }
      patchDownloadHistory(downloadId, { addTorrentResult }).catch(() => {}); // 存储添加种子结果，方便后续调试
    } catch (e) {
      logger({ msg: "Error adding torrent to downloader", data: loggerData });
      errorMessage = getErrorMessage(e);
    }
  } else {
    errorMessage = `Downloader is missing or disabled: ${downloaderId}`;
  }

  return { downloadStatus, errorMessage };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export async function getDownloadHistory() {
  return await (await ptdIndexDb).getAll("download_history");
}

onMessage("getDownloadHistory", getDownloadHistory);

export async function getDownloadHistoryById(downloadId: TTorrentDownloadKey) {
  return await (await ptdIndexDb).get("download_history", downloadId);
}

onMessage("getDownloadHistoryById", async ({ data: downloadId }) => (await getDownloadHistoryById(downloadId))!);

export async function setDownloadHistory(data: ITorrentDownloadMetadata) {
  const allowedSave = await isAllowedSaveDownloadHistory();
  return allowedSave ? await (await ptdIndexDb).put("download_history", data) : 0;
}

export async function patchDownloadHistory(downloadId: TTorrentDownloadKey, data: Partial<ITorrentDownloadMetadata>) {
  const allowedSave = await isAllowedSaveDownloadHistory();
  const downloadHistory = await getDownloadHistoryById(downloadId);
  if (allowedSave && downloadHistory) {
    await setDownloadHistory({ ...downloadHistory, ...data });
  }
}

async function setDownloadStatus(
  downloadId: TTorrentDownloadKey,
  downloadStatus: TTorrentDownloadStatus,
): Promise<TTorrentDownloadStatus> {
  await patchDownloadHistory(downloadId, { downloadStatus }).catch(() => {});
  return downloadStatus;
}

// ⚠️ 这个 handler 曾经缺失：`messages.ts` 有协议声明、`background/utils/alarms.ts` 有两处调用
// （重下载失败时把下载历史标成 failed），但全仓没有 `onMessage("setDownloadHistoryStatus", ...)`
// —— 于是那条兜底必然抛「无 handler」，又被调用点紧跟的 `.catch()` 吞掉，
// 下载历史就停在中途状态，界面上看起来像是还在下载。
// 注意 handler 不能返回状态值（协议声明的是 void），否则类型检查会拦下来。
onMessage("setDownloadHistoryStatus", async ({ data }) => {
  await setDownloadStatus(data.downloadId, data.status);
});

export async function deleteDownloadHistoryById(downloadId: TTorrentDownloadKey) {
  return await (await ptdIndexDb).delete("download_history", downloadId);
}

onMessage("deleteDownloadHistoryById", async ({ data: downloadId }) => await deleteDownloadHistoryById(downloadId));

export async function clearDownloadHistory() {
  return await (await ptdIndexDb).clear("download_history");
}

onMessage("clearDownloadHistory", clearDownloadHistory);

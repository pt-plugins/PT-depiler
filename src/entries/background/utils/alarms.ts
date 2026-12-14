import { format, isValid } from "date-fns";
import { defineJobScheduler } from "@webext-core/job-scheduler";
import { EResultParseStatus, type TSiteID } from "@ptd/site/types/base.ts";
import type { IUserInfo } from "@ptd/site/types/userinfo.ts";

import { extStorage } from "@/storage.ts";
import { isUserInfoQueueCancelledError, onMessage, sendMessage } from "@/messages.ts";
import { IDownloadTorrentOption, IMetadataPiniaStorageSchema } from "@/shared/types.ts";

import { setupOffscreenDocument } from "./offscreen.ts";
import { sleep } from "~/helper.ts";

export enum EJobType {
  FlushUserInfo = "flushUserInfo",
  ReDownloadTorrent = "reDownloadTorrent",
  AutoBackup = "autoBackup",
}

const jobs = defineJobScheduler();

function autoFlushUserInfo(retryIndex: number = 0) {
  return async () => {
    await setupOffscreenDocument();

    const configStore = (await extStorage.getItem("config"))!;

    // 获取自动刷新参数
    const {
      enabled = false,
      interval = 1,
      afterTime = "00:00",
      retry: { max: retryMax = 0, interval: retryInterval = 5 } = {},
    } = configStore?.userInfo?.autoReflush ?? {};

    // 如果未启用自动刷新，则直接返回
    if (!enabled) {
      return;
    }

    const curDate = new Date();
    const curDateFormat = format(curDate, "yyyy-MM-dd");
    let metadataStore = (await extStorage.getItem("metadata"))!;

    // 如果不是重试，则要检查是否满足刷新条件
    if (retryIndex === 0) {
      // 检查当前时间是否在允许的刷新时间之后
      const [afterHour, afterMinute] = afterTime.split(":").map((v) => parseInt(v));
      if (curDate.getHours() < afterHour || (curDate.getHours() === afterHour && curDate.getMinutes() < afterMinute)) {
        sendMessage("logger", {
          msg: `Auto-refreshing user information paused since current time is before the allowed refresh time.`,
        }).catch(() => {});
        return;
      }

      metadataStore = (await extStorage.getItem("metadata"))!;
      const lastFlushDateFormat = format(metadataStore.lastUserInfoAutoFlushAt, "yyyy-MM-dd");

      // 如果不是同一天，则不检查距离上次刷新时间是否超过了设定的间隔，这样能保证至少每天刷新一次（即启动浏览器后第一次检查）
      if (curDateFormat === lastFlushDateFormat) {
        const nextFlushTime = metadataStore.lastUserInfoAutoFlushAt + interval * 60 * 60 * 1000; // interval in hours
        // 确保距离上次刷新时间已经超过了设定的间隔
        if (curDate.getTime() < nextFlushTime) {
          sendMessage("logger", {
            msg: `Auto-refreshing user information paused since refresh interval not reached.`,
          }).catch(() => {});
          return;
        }
      }
    }

    sendMessage("logger", {
      msg: `Auto-refreshing user information at ${curDateFormat}${retryIndex > 0 ? `(Retry #${retryIndex})` : ""}`,
    }).catch(() => {});

    let processedSiteCount = 0;
    const failFlushSites: TSiteID[] = [];
    /** 本轮成功抓取的记录：历史留到循环结束后一次性写入，避免每个站点都整份读写一次 userInfo */
    const flushedUserInfo: IUserInfo[] = [];

    /**
     * 由于是后台任务，所以我们不使用 promise 来并行处理，以确保 flushQueue 中永远只有一个任务在运行，
     * 防止用户设置的并发数过大而被浏览器block
     */
    metadataStore = (await extStorage.getItem("metadata"))!; // 遍历 metadataStore 中添加的站点
    for (const [siteId, siteConfig] of Object.entries(metadataStore.sites)) {
      if (!siteConfig.isOffline && siteConfig.allowQueryUserInfo) {
        try {
          // 今天已成功刷新过则跳过：读循环前的 metadata 快照，不再逐站整份读历史库（#1819）。
          // 只认 success —— 历史库只在成功时写记录，否则失败站点会被误判为已刷新，retry 随之失效。
          const lastUserInfo = metadataStore.lastUserInfo?.[siteId];
          const refreshedToday =
            lastUserInfo?.status === EResultParseStatus.success &&
            typeof lastUserInfo.updateAt === "number" &&
            isValid(lastUserInfo.updateAt) &&
            format(lastUserInfo.updateAt, "yyyy-MM-dd") === curDateFormat;
          if (!refreshedToday) {
            const userInfoResult = await sendMessage("getSiteUserInfoResult", { siteId, deferHistory: true });
            if (userInfoResult.status === EResultParseStatus.success) {
              flushedUserInfo.push(userInfoResult);
            } else if (userInfoResult.status !== EResultParseStatus.passParse) {
              failFlushSites.push(siteId);
            }
            processedSiteCount += 1;
          }
        } catch (e) {
          // 队列被用户主动取消（p-queue 10 的 clear() 会以 AbortError 结束被移除的排队任务）：
          // 不再继续排队本轮剩余站点，也不算该站点刷新失败
          if (isUserInfoQueueCancelledError(e)) {
            break;
          }
          failFlushSites.push(siteId);
        }
      }
    }

    // 本轮成功的记录一次性写入历史：整份 userInfo 只读、写各一次（#1819 实测 70 站一次性写入约 4 秒）
    if (flushedUserInfo.length > 0) {
      try {
        await sendMessage("setSiteUserInfoHistory", flushedUserInfo);
      } catch (e) {
        sendMessage("logger", {
          msg: `Failed to write user info history for ${flushedUserInfo.length} sites: ${e instanceof Error ? e.message : String(e)}`,
          level: "error",
        }).catch(() => {});
      }
    }

    sendMessage("logger", {
      msg: `Auto-refreshing user information finished, ${processedSiteCount} sites processed, ${failFlushSites.length} failed.`,
      data: { failFlushSites },
    }).catch(() => {});

    // 将刷新时间存入 metadataStore
    metadataStore = (await extStorage.getItem("metadata"))!;
    metadataStore.lastUserInfoAutoFlushAt = new Date().getTime(); // 刷新时间应该是实际完成时间
    await extStorage.setItem("metadata", metadataStore);

    // 如果本次有失败的刷新操作，则设置重试
    if (failFlushSites.length > 0 && retryIndex < retryMax) {
      sendMessage("logger", {
        msg: `Retrying auto-refresh for ${failFlushSites.length} failed sites in ${retryInterval} minutes (Retry #${retryIndex + 1})`,
      }).catch(() => {});
      await jobs.scheduleJob({
        id: EJobType.FlushUserInfo + "-Retry-" + retryIndex,
        type: "once",
        date: +curDate + retryInterval * 60 * 1000, // retryInterval in minutes
        execute: autoFlushUserInfo(retryIndex + 1),
      });
    }
  };
}

// noinspection JSIgnoredPromiseFromCall
jobs.scheduleJob({
  id: EJobType.FlushUserInfo,
  type: "interval",
  duration: 1000 * 60 * 10, // check every 10 minutes
  immediate: true,
  execute: autoFlushUserInfo(),
});

/**
 * 自动备份：检查所有已启用且设置了备份间隔的备份服务器，在满足条件时触发备份
 */
function autoBackup() {
  return async () => {
    await setupOffscreenDocument();

    const metadataStore = (await extStorage.getItem("metadata")) as IMetadataPiniaStorageSchema | undefined;
    if (!metadataStore?.backupServers) {
      return;
    }

    const now = Date.now();

    for (const [serverId, serverConfig] of Object.entries(metadataStore.backupServers)) {
      // 仅处理已启用且有备份间隔的服务器
      if (!serverConfig.enabled || !serverConfig.backupInterval || serverConfig.backupInterval <= 0) {
        continue;
      }

      const intervalMs = serverConfig.backupInterval * 60 * 60 * 1000;
      const lastBackup = serverConfig.lastBackupAt ?? 0;

      if (now - lastBackup >= intervalMs) {
        sendMessage("logger", {
          msg: `Auto-backup triggered for [${serverConfig.name}] (interval: ${serverConfig.backupInterval}h)`,
        }).catch(() => {});

        try {
          const backupFields = serverConfig.backupFields ?? [];
          const ok = await sendMessage("exportBackupData", {
            backupServerId: serverId,
            backupFields,
          });

          if (!ok) {
            sendMessage("logger", {
              msg: `Auto-backup failed for [${serverConfig.name}] (returned false)`,
            }).catch(() => {});
          }
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          sendMessage("logger", {
            msg: `Auto-backup failed for [${serverConfig.name}]: ${errMsg}`,
          }).catch(() => {});
        }
      }
    }
  };
}

// noinspection JSIgnoredPromiseFromCall
jobs.scheduleJob({
  id: EJobType.AutoBackup,
  type: "interval",
  duration: 1000 * 60 * 10, // check every 10 minutes
  immediate: true,
  execute: autoBackup(),
});

function doReDownloadTorrent(downloadOption: IDownloadTorrentOption) {
  return async () => {
    await setupOffscreenDocument();
    // 按照相同的方式重新下载种子到下载器
    await sendMessage("downloadTorrent", downloadOption);
  };
}

onMessage("reDownloadTorrent", async ({ data }) => {
  // 如果需要等待的时间小于 30s，那么直接在 service worker 中等待
  if (data.leftInterval < 30 * 1000) {
    await sleep(data.leftInterval);
    doReDownloadTorrent(data)().catch(() => {
      sendMessage("setDownloadHistoryStatus", { downloadId: data.downloadId, status: "failed" }).catch(() => {});
    });
  } else {
    jobs
      .scheduleJob({
        id: EJobType.ReDownloadTorrent + "-" + data.downloadId,
        type: "once",
        date: Date.now() + 1000 * 30, // 0.5 minute later
        execute: doReDownloadTorrent(data),
      })
      .catch(() => {
        sendMessage("setDownloadHistoryStatus", { downloadId: data.downloadId, status: "failed" }).catch(() => {});
      });
  }
});

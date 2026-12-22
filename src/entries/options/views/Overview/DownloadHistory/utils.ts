import { throttle } from "es-toolkit";
import { computed, reactive, shallowRef } from "vue";
import { sendMessage } from "@/messages.ts";
import { useTableCustomFilter } from "@/options/directives/useAdvanceFilter.ts";

import type { ITorrentDownloadMetadata, TTorrentDownloadKey } from "@/shared/types.ts";

// 使用 shallowRef 优化大量下载历史数据的性能
export const downloadHistory = shallowRef<Record<TTorrentDownloadKey, ITorrentDownloadMetadata>>({});
export const downloadHistoryList = computed(() => Object.values(downloadHistory.value));

export const tableCustomFilter = useTableCustomFilter({
  parseOptions: {
    keywords: ["siteId", "downloaderId", "downloadStatus"],
    ranges: ["downloadAt"],
  },
  titleFields: ["title", "subTitle"],
  initialItems: downloadHistoryList,
  format: {
    downloadAt: "date",
  },
});

// 使用 setTimeout 监听下载状态变化
const watchingMap = reactive<Record<TTorrentDownloadKey, number>>({});
const isActiveDownloadStatus = (status: ITorrentDownloadMetadata["downloadStatus"]) =>
  status === "downloading" || status === "pending";

function watchDownloadHistory(downloadHistoryId: TTorrentDownloadKey) {
  watchingMap[downloadHistoryId] = setTimeout(async () => {
    let history: ITorrentDownloadMetadata | undefined;
    try {
      history = await sendMessage("getDownloadHistoryById", downloadHistoryId);
    } catch (e) {
      console.error(`[PTD] Failed to refresh download history #${downloadHistoryId}:`, e);
      delete watchingMap[downloadHistoryId];
      return;
    }

    // 轮询期间列表可能已被刷新/删除，此时不要用旧请求的结果把记录写回来
    const current = downloadHistory.value[downloadHistoryId];
    if (!current) {
      delete watchingMap[downloadHistoryId];
      return;
    }

    if (!history) {
      // 记录在轮询期间被删除：从列表移除并停止轮询
      const remaining = { ...downloadHistory.value };
      delete remaining[downloadHistoryId];
      downloadHistory.value = remaining;
      tableCustomFilter.buildAdvanceItemPropsFn();
      delete watchingMap[downloadHistoryId];
      return;
    }

    const statusChanged = current.downloadStatus !== history.downloadStatus;
    // shallowRef 不会追踪属性级写入，必须替换整个对象才能触发表格重新计算
    downloadHistory.value = { ...downloadHistory.value, [downloadHistoryId]: history };
    if (statusChanged) {
      // downloadStatus 是高级筛选的可选值，状态变化后同步重建候选项
      tableCustomFilter.buildAdvanceItemPropsFn();
    }

    if (isActiveDownloadStatus(history.downloadStatus)) {
      watchDownloadHistory(downloadHistoryId);
    } else {
      delete watchingMap[downloadHistoryId];
    }
  }, 1e3) as unknown as number;
}

export function clearWatchingMap() {
  for (const key of Object.keys(watchingMap)) {
    clearTimeout(watchingMap[key as unknown as number]);
    delete watchingMap[key as unknown as number];
  }
}

function loadDownloadHistory() {
  // 首先清除所有的下载状态监听
  clearWatchingMap();

  sendMessage("getDownloadHistory", undefined)
    .then((history: ITorrentDownloadMetadata[]) => {
      const nextHistory: Record<TTorrentDownloadKey, ITorrentDownloadMetadata> = {};
      history.forEach((item) => {
        nextHistory[item.id!] = item;
        if (isActiveDownloadStatus(item.downloadStatus)) {
          watchDownloadHistory(item.id!);
        }
      });
      // 整体替换引用，确保 computed（表格 / 高级筛选）能感知这次刷新
      downloadHistory.value = nextHistory;
      tableCustomFilter.buildAdvanceItemPropsFn();
    })
    .catch(() => {});
}

export const throttleLoadDownloadHistory = throttle(loadDownloadHistory, 1e3);

export const downloadStatusMap: Record<
  ITorrentDownloadMetadata["downloadStatus"],
  { title: string; icon: string; color: string }
> = {
  downloading: { title: "下载中", icon: "mdi-download", color: "blue" },
  pending: { title: "等待中", icon: "mdi-clock", color: "orange" },
  completed: { title: "已完成", icon: "mdi-check", color: "green" },
  failed: { title: "错误", icon: "mdi-alert", color: "red" },
};

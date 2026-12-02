import PQueue from "p-queue";
import { markRaw, onMounted, ref, shallowRef } from "vue";
import { omit } from "es-toolkit";
import { type IMediaServerItem, type IMediaServerSearchOptions } from "@ptd/mediaServer";

import { sendMessage } from "@/messages.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { useConfigStore } from "@/options/stores/config.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";
import type { TMediaServerKey } from "@/shared/types.ts";
import { EResultParseStatus } from "@ptd/site";
const runtimeStore = useRuntimeStore();
const configStore = useConfigStore();
const metadataStore = useMetadataStore();

export const searchMediaServerIds = ref<TMediaServerKey[]>(
  metadataStore.getEnabledMediaServers.map((mediaServer) => mediaServer.id) ?? [],
);

export const searchQueue = new PQueue({ concurrency: 1 }); // 默认设置为 1，避免并发搜索

searchQueue.addEventListener("active", () => {
  runtimeStore.mediaServerSearch.isSearching = true;
  // 启动后，根据 configStore 的值，自动更新 searchQueue 的并发数
  if (searchQueue.concurrency != configStore.mediaServerEntity.queueConcurrency) {
    searchQueue.concurrency = configStore.mediaServerEntity.queueConcurrency;
    sendMessage("logger", { msg: `Search queue concurrency changed to: ${searchQueue.concurrency}` }).catch(() => {});
  }
});

searchQueue.addEventListener("idle", () => {
  runtimeStore.mediaServerSearch.isSearching = false;
});

export async function doSearch(option: { searchKey?: string; loadMore?: boolean } = {}) {
  const { searchKey = "", loadMore = false } = option;

  if (searchKey != runtimeStore.mediaServerSearch.searchKey) {
    runtimeStore.resetMediaServerSearchData();
  }

  runtimeStore.mediaServerSearch.searchKey = searchKey;

  for (const mediaServerId of searchMediaServerIds.value) {
    // noinspection ES6MissingAwait
    searchQueue.add(async () => {
      // 请求真正发出前再校验一次：排队期间筛选可能已经变化，只向当前筛选出的服务器发送请求（#1599）
      if (!searchMediaServerIds.value.includes(mediaServerId)) {
        return;
      }

      let searchOptions: IMediaServerSearchOptions = { limit: configStore.mediaServerEntity.searchLimit ?? 50 };
      if (loadMore) {
        searchOptions = runtimeStore.mediaServerSearch.searchStatus[mediaServerId]?.options ?? {};
        searchOptions.startIndex = (searchOptions.startIndex ?? 0) + (searchOptions.limit ?? 0);
      }

      const searchResult = await sendMessage("getMediaServerSearchResult", {
        mediaServerId,
        keywords: searchKey,
        options: searchOptions,
      });

      runtimeStore.mediaServerSearch.searchStatus[mediaServerId] = {
        ...omit(searchResult, ["items"]),
        canLoadMore: false,
      };

      if (searchResult.status !== EResultParseStatus.success) {
        const mediaServerDetail = metadataStore.mediaServers[mediaServerId];
        // 只有认证类失败才提示检查认证信息，其余（超时/网络不可达/解析异常）展示真实原因（#1396）
        const failReason =
          searchResult.status === EResultParseStatus.needLogin
            ? "请检查认证信息"
            : (searchResult.errorMessage ?? "未知错误");
        runtimeStore.showSnackbar(
          `媒体服务器 ${mediaServerDetail.name} [${mediaServerDetail.address}] 更新失败：${failReason}`,
          {
            color: "error",
          },
        );
        return;
      }

      // 已存在的条目（同一 url）用新数据原位替换，保证收藏、观看状态等能随再次搜索刷新，而不是被当作重复丢弃
      for (const item of searchResult.items) {
        const existingIndex = runtimeStore.mediaServerSearch.searchResult.findIndex((r) => r.url === item.url);
        if (existingIndex !== -1) {
          runtimeStore.mediaServerSearch.searchResult[existingIndex] = markRaw(item);
        } else {
          runtimeStore.mediaServerSearch.searchResult.push(markRaw(item));
        }
      }

      // 如果本次有返回结果，则认为可以加载更多
      if (searchResult.items.length > 0) {
        runtimeStore.mediaServerSearch.searchStatus[mediaServerId].canLoadMore = true;
      }
    });
  }
}

/** 剧集编号：S01E05（季号缺失时只给 E05）；电影等非剧集条目返回 undefined */
export function getEpisodeCode(item: IMediaServerItem): string | undefined {
  if (typeof item.indexNumber !== "number") return undefined;
  const season =
    typeof item.parentIndexNumber === "number" ? `S${String(item.parentIndexNumber).padStart(2, "0")}` : "";
  return `${season}E${String(item.indexNumber).padStart(2, "0")}`;
}

/** 剧集类条目：Emby / Jellyfin 是 Series / Season / Episode，Plex 是 Show / show / season / episode */
const SERIES_ITEM_TYPES = new Set(["Series", "Season", "Episode", "Show", "show", "season", "episode"]);

export function isSeriesItemType(type?: string): boolean {
  return !!type && SERIES_ITEM_TYPES.has(type);
}

/** 播放类视图（继续播放 / 收藏 / 媒体库）里，一台媒体服务器的加载状态与数据 */
export interface IMediaServerGroup<T> {
  serverId: TMediaServerKey;
  name: string;
  /** 服务器类型（emby / jellyfin …），用于取图标 */
  type: string;
  loading: boolean;
  error?: string;
  /** null = 该服务器不支持此视图（与「支持但为空数组」区分，UI 文案不同） */
  data: T | null;
}

/**
 * 按启用的媒体服务器并发拉取播放类视图的数据，每台服务器各自 loading / error，
 * 一台失败不影响其余服务器的展示。
 *
 * 服务器顺序直接取 `getSortedEnabledMediaServers`（设置页里的排序 id，默认 100，越大越靠前）。
 */
export function useMediaServerGroups<T>(loader: (serverId: TMediaServerKey) => Promise<T | null>) {
  // shallowRef: 条目数组本身是不可变替换的，没必要把几百条媒体条目做深度响应式转换
  const groups = shallowRef<IMediaServerGroup<T>[]>([]);

  async function loadGroup(group: IMediaServerGroup<T>) {
    group.loading = true;
    group.error = undefined;
    try {
      // T 在调用方都是数组类型，这里的 Awaited<T> 只是泛型推断的噪音
      group.data = (await loader(group.serverId)) as T | null;
    } catch (e) {
      group.error = e instanceof Error ? e.message : String(e);
    } finally {
      group.loading = false;
      groups.value = [...groups.value]; // shallowRef 只跟踪数组引用，改完要整体替换一次
    }
  }

  async function refresh() {
    const pending: IMediaServerGroup<T>[] = metadataStore.getSortedEnabledMediaServers.map((mediaServer) => ({
      serverId: mediaServer.id,
      name: mediaServer.name,
      type: mediaServer.type,
      loading: true,
      data: null,
    }));
    groups.value = pending;

    await Promise.all(pending.map((group) => loadGroup(group)));
  }

  /** 单个服务器的强制刷新（页面里每台服务器标题后面的刷新按钮） */
  async function refreshGroup(serverId: TMediaServerKey) {
    const group = groups.value.find((g) => g.serverId === serverId);
    if (group) {
      await loadGroup(group);
    }
  }

  onMounted(refresh);

  return { groups, refreshGroup };
}

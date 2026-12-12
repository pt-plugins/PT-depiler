import { computed } from "vue";
import { useDebounceFn } from "@vueuse/core";
import { ITorrentTag } from "@ptd/site";

import { routerInstance } from "@/options/plugins/router.ts";
import { useConfigStore } from "@/options/stores/config.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";
import { useTableCustomFilter } from "@/options/directives/useAdvanceFilter.ts";

const runtimeStore = useRuntimeStore();
const configStore = useConfigStore();
const metadataStore = useMetadataStore();

/**
 * 初始筛选词：地址栏没有带 filters 时，回退到上一次的筛选词，且仅在开启 saveLastFilter 时
 * （筛选词、地址栏 filters 与 lastSearchFilter 三者的数据流见 Index.vue）。
 */
function getInitialSearchValue(): string {
  return configStore.searchEntity.saveLastFilter ? (metadataStore.lastSearchFilter ?? "") : "";
}

export const tableCustomFilter = useTableCustomFilter({
  parseOptions: {
    keywords: ["site", "tags", "status"],
    ranges: ["time", "size", "seeders", "leechers", "completed", "downloadVolumeFactor", "uploadVolumeFactor"],
  },
  titleFields: ["title", "subTitle"],
  initialSearchValue: getInitialSearchValue(),
  initialItems: computed(() => runtimeStore.search.searchResult),
  format: {
    tags: {
      parse: (value: ITorrentTag | string) => ((value ?? {}) as ITorrentTag).name ?? value,
    },
    time: "date",
    size: "size",
    // 滑块步进会产出 0.35000000000000003 这类浮点噪声，生成过滤词时统一保留两位小数
    downloadVolumeFactor: {
      parse: (value: number | string) => Number(value),
      build: (value: number | string) => String(Math.round(Number(value) * 100) / 100),
    },
    uploadVolumeFactor: {
      parse: (value: number | string) => Number(value),
      build: (value: number | string) => String(Math.round(Number(value) * 100) / 100),
    },
  },
});

/**
 * store 的恢复是异步的：存储体积大时，模块加载那一刻拿到的还是默认值（空筛选词）。
 * 等 store 就绪后按同样的规则重算一次；筛选词已有值、或地址栏带了 filters（含 `filters=`）时除外，
 * 这两种情况都已经有明确的值在生效。
 * 快照自带筛选词时也除外：那是比 lastSearchFilter 更高优先级的值，由 Index.vue 的 applySnapshotFilter 应用
 * （空串同样是明确保存的值，此时不要再被 lastSearchFilter 覆盖）。
 */
async function restoreInitialSearchValue() {
  await Promise.all([configStore.$onReady(), metadataStore.$onReady()]);

  const initialSearchValue = getInitialSearchValue();
  if (!initialSearchValue || tableCustomFilter.tableWaitFilterRef.value) return;

  const routeQuery = routerInstance.currentRoute.value.query;
  if (routeQuery.filters !== undefined) return;

  const snapshotId = typeof routeQuery.snapshot === "string" ? routeQuery.snapshot : undefined;
  if (snapshotId && typeof metadataStore.snapshots[snapshotId]?.filter === "string") return;

  tableCustomFilter.tableWaitFilterRef.value = initialSearchValue;
  tableCustomFilter.buildFilterDictFn(initialSearchValue);
}

// noinspection JSIgnoredPromiseFromCall
restoreInitialSearchValue().catch(() => {});

/**
 * 保存「上一次使用的搜索筛选词」（ #1480 ）。
 *
 * 只有用户主动设置的筛选词才记录：手动输入输入框、或通过高级筛选对话框生成（两者都会调用
 * `recordUserSearchFilter`）。从地址栏 `?filters=`、快照保存的筛选词恢复的值，以及 doSearch
 * 清理站点关键词、快速站点筛选等程序化重写的值都不记录 —— 否则打开过的链接 / 快照会把
 * 「上一次使用」污染成别人的筛选词。
 *
 * 写成防抖而不是监听 tableFilterRef：监听拿到的是「落地值」，无法区分它来自用户输入还是程序化恢复。
 */
const debouncedSaveLastSearchFilter = useDebounceFn((filter: string) => {
  if (!configStore.searchEntity.saveLastFilter) return;
  // noinspection JSIgnoredPromiseFromCall
  metadataStore.setLastSearchFilter(filter);
}, 500);

/** 用户主动设置筛选词（输入框手动输入、高级筛选对话框生成）时调用，按 saveLastFilter 开关记录 */
export function recordUserSearchFilter(filter: string) {
  debouncedSaveLastSearchFilter(filter);
}

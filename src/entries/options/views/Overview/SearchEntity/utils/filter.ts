import { computed, watch } from "vue";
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
 */
async function restoreInitialSearchValue() {
  await Promise.all([configStore.$onReady(), metadataStore.$onReady()]);

  const initialSearchValue = getInitialSearchValue();
  if (!initialSearchValue || tableCustomFilter.tableWaitFilterRef.value) return;
  if (routerInstance.currentRoute.value.query.filters !== undefined) return;

  tableCustomFilter.tableWaitFilterRef.value = initialSearchValue;
  tableCustomFilter.buildFilterDictFn(initialSearchValue);
}

// noinspection JSIgnoredPromiseFromCall
restoreInitialSearchValue().catch(() => {});

// 筛选词变化 → 写回 store（开启 saveLastFilter 时）；地址栏 filters 的写回在 Index.vue（需要 router）
watch(tableCustomFilter.tableFilterRef, (newValue) => {
  if (configStore.searchEntity.saveLastFilter) {
    // noinspection JSIgnoredPromiseFromCall
    metadataStore.setLastSearchFilter(newValue);
  }
});

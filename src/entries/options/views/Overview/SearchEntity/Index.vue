<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import { useRouteQuery } from "@vueuse/router";
import { useI18n } from "vue-i18n";
import { useDisplay, type DataTableHeader } from "vuetify";
import { EResultParseStatus, ETorrentStatus, getTorrentVolumeFactors, promotionToTags } from "@ptd/site";

import { sanitizeSearchFilter, useMetadataStore } from "@/options/stores/metadata.ts";
import { useConfigStore } from "@/options/stores/config.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { useTableColumnFit } from "@/options/directives/useTableColumnFit.ts";
import { formatDate, formatSize, formatTimeAgo } from "@/options/utils.ts";
import type { ISearchResultTorrent, TSearchSnapshotKey } from "@/shared/types.ts";

import SiteName from "@/options/components/SiteName.vue";
import SiteFavicon from "@/options/components/SiteFavicon/Index.vue";
import TorrentTitleTd from "@/options/components/TorrentTitleTd.vue";

import ActionTd from "./ActionTd.vue";
import TorrentProcessTd from "./TorrentProcessTd.vue";
import QuickFilterNotice from "./QuickFilterNotice.vue";
import SearchStatusDialog from "./SearchStatusDialog.vue";
import SaveSnapshotDialog from "./SaveSnapshotDialog.vue";
import AdvanceFilterGenerateDialog from "./AdvanceFilterGenerateDialog.vue";

// 主要助手方法
import { recordUserSearchFilter, tableCustomFilter } from "./utils/filter";
import { doSearch, retrySearch, searchPlanStatus, searchQueue } from "./utils/search";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const configStore = useConfigStore();
const metadataStore = useMetadataStore();
const runtimeStore = useRuntimeStore();
const display = useDisplay();

const showAdvanceFilterGenerateDialog = ref<boolean>(false);
const showSearchStatusDialog = ref<boolean>(false);
const showSaveSnapshotDialog = ref<boolean>(false);

/** 优惠信息的展示形式：tags（默认，仅标签）/ factor / both / none（不显示），见 SetBase → 搜索 */
const promotionDisplay = computed<"tags" | "factor" | "both" | "none">(() => {
  const value = configStore.searchEntifyControl.promotionDisplay;
  return value === "factor" || value === "both" || value === "none" ? value : "tags";
});
const showPromoColumn = computed(() => promotionDisplay.value === "factor" || promotionDisplay.value === "both");

/** 种子标题超长时的显示方式（设置页与搜索页显示偏好共用同一配置） */
const titleDisplayModeOptions = computed(() => [
  { title: t("SearchEntity.index.titleDisplayModeOptions.end"), value: "end" },
  { title: t("SearchEntity.index.titleDisplayModeOptions.middle"), value: "middle" },
  { title: t("SearchEntity.index.titleDisplayModeOptions.scroll"), value: "scroll" },
]);

const fullTableHeader = computed(
  () =>
    [
      { title: t("common.site"), key: "site", align: "center", props: { disabled: true } },
      {
        title: t("SearchEntity.index.table.title"),
        key: "title",
        align: "start",
        minWidth: "30rem",
        ...(display.smAndDown.value ? { maxWidth: "32vw" } : {}),
        props: { disabled: true },
      },
      { title: t("SearchEntity.index.table.category"), key: "category", align: "center" },
      ...(showPromoColumn.value
        ? [
            {
              title: t("SearchEntity.index.table.downloadVolumeFactor"),
              key: "downloadVolumeFactor",
              align: "center",
              sortRaw: promoSortRaw,
            },
          ]
        : []),
      { title: t("SearchEntity.index.table.size"), key: "size", align: "end" },
      { title: t("SearchEntity.index.table.seeders"), key: "seeders", align: "end" },
      { title: t("SearchEntity.index.table.leechers"), key: "leechers", align: "end" },
      { title: t("SearchEntity.index.table.completed"), key: "completed", align: "end" },
      { title: t("SearchEntity.index.table.comments"), key: "comments", align: "end" },
      { title: t("SearchEntity.index.table.time"), key: "time", align: "center" },
      {
        title: t("common.action"),
        key: "action",
        align: "center",
        sortable: false,
        props: { disabled: true },
      },
    ] as (DataTableHeader & { props?: any })[],
);

const tableHeader = computed(() => {
  return fullTableHeader.value.filter(
    (item) => item?.props?.disabled || configStore.tableBehavior.SearchEntity.columns!.includes(item.key!),
  ) as DataTableHeader[];
});

/**
 * 优惠信息展示形式与列配置同步：切到 factor / both 时自动勾选「优惠」列，
 * 切回 tags 时取消（顺带清理旧版本残留在列配置里的 key）。
 * 只监听模式变化，这样用户在 factor 模式下仍可在列选择器里手动取消该列。
 */
watch(
  showPromoColumn,
  (enabled, oldEnabled) => {
    if (enabled === oldEnabled) return;

    const columns = configStore.tableBehavior.SearchEntity.columns ?? [];
    const hasPromoColumn = columns.includes("downloadVolumeFactor");
    if (enabled && !hasPromoColumn) {
      configStore.updateTableBehavior("SearchEntity", "columns", [...columns, "downloadVolumeFactor"]);
    } else if (!enabled && hasPromoColumn) {
      configStore.updateTableBehavior(
        "SearchEntity",
        "columns",
        columns.filter((key) => key !== "downloadVolumeFactor"),
      );
    }
  },
  { immediate: true },
);

const { tableFilterRef, tableWaitFilterRef, tableFilterFn, buildAdvanceItemPropsFn, buildFilterDictFn } =
  tableCustomFilter;

// 使用 shallowRef 优化：种子对象数组不需要深度响应式，提升性能
const tableSelectedRaw = shallowRef<ISearchResultTorrent[]>([]);

/**
 * 筛选词 × 地址栏 filters × 快照保存的筛选词 × metadataStore.lastSearchFilter（ #1480 ）
 *
 * 读取时的优先级，自高到低：
 *  1. 地址栏 filters：写在链接里（收藏 / 分享 / 前进后退 / 手动修改），进入页面或变化时以它为准；
 *     没带 filters 的跳转不改变当前筛选词；
 *  2. 快照保存的筛选词：切换到某个快照时以它为准（仅在该快照带了筛选词时），见 applySnapshotFilter；
 *  3. 上一次的筛选词：仅在地址栏没有 filters、快照也没有筛选词且开启 saveLastFilter 时作为初始值，
 *     见 utils/filter.ts；
 *  4. 都没有时为空。
 *
 * 筛选词变化后写回两处，这样收藏页面即可同时保存搜索词与筛选词：
 *  - store：仅「用户主动设置」的筛选词（手动输入、高级筛选对话框生成）在 saveLastFilter 开启时写回
 *    lastSearchFilter，见 recordUserSearchFilter；从地址栏 / 快照恢复的值不会被存成「上一次使用」；
 *  - 地址栏：routeFilters（useRouteQuery），见下方 syncFiltersToRoute。
 *
 * 快照的筛选词只在「创建快照」时从当前筛选词采集（写入快照元信息），之后可在快照列表的编辑对话框中修改；
 * 在快照页改动筛选词不会反写快照，只影响当前视图（与地址栏 / lastSearchFilter 的既有数据流一致）。
 */

/** 地址栏里的筛选词：与 route.query.filters 双向绑定，写回用 replace、不新增历史记录 */
const routeFilters = useRouteQuery("filters");

/** 地址栏 filters 的值（`?filters` / `?filters=` 视为空串），没带时返回 undefined */
function getRouteFilters(value: typeof routeFilters.value): string | undefined {
  if (value === undefined) return undefined;
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** 地址栏 snapshot 的值（数组取第一个，空值视为没带） */
function getRouteSnapshot(value: typeof route.query.snapshot | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value) || undefined;
}

/** 把筛选词应用到输入框与高级筛选字典；需在 doSearch 之后调用，否则会被其中的站点筛选重置覆盖 */
function applyFilters(filters: string) {
  buildFilterDictFn(filters);
  tableWaitFilterRef.value = filters;
}

/**
 * 输入框里的筛选词变化：这是用户手动输入（含点清除按钮），先登记来源再重建高级筛选字典。
 * 只有这类用户主动设置的筛选词才会写回 lastSearchFilter；`applyFilters` 恢复地址栏 / 快照的值不算。
 */
function onFilterInput(value: string) {
  recordUserSearchFilter(value);
  buildFilterDictFn(value);
}

/** 搜索已触发：把一次性的强制搜索信号 flush 从地址栏清掉，其余参数不动 */
function removeRouteFlush() {
  const query: LocationQueryRaw = { ...route.query };
  delete query.flush;
  router.replace({ query });
}

/**
 * 把当前筛选词写回地址栏：只更新 filters（为空时移除）。
 * 地址栏里还有 flush 时先不写 —— useRouteQuery 写回会把地址栏里的其它参数原样带上，而 flush 是一次性的
 * 强制搜索信号，不能随 query 同步残留；清掉之后上面的 watch 会再执行到这里。
 */
function syncFiltersToRoute() {
  if (route.query.flush !== undefined) return;
  routeFilters.value = sanitizeSearchFilter(tableFilterRef.value) || undefined;
}

/**
 * 切换到快照时应用快照里保存的筛选词（ #1480 ）。
 * metadataStore 的恢复是异步的，所以先等 store 就绪再取，否则拿到的还是默认的空快照列表。
 *
 * 只在「切换到该快照」时调用：之后在快照页里增删筛选词是用户自己的操作，不再被快照反覆盖。
 */
async function applySnapshotFilter(snapshotId: TSearchSnapshotKey) {
  await metadataStore.$onReady();

  // 等待期间可能已经离开这个快照，或地址栏已经给出了优先级更高的 filters
  if (getRouteSnapshot(route.query.snapshot) !== snapshotId) return;
  if (getRouteFilters(routeFilters.value) !== undefined) return;

  const savedFilter = metadataStore.snapshots[snapshotId]?.filter;
  if (typeof savedFilter !== "string") {
    // 旧快照没有保存过筛选词：保持当前筛选词（由 lastSearchFilter 兜底）并写回地址栏
    syncFiltersToRoute();
    return;
  }

  const filters = sanitizeSearchFilter(savedFilter);
  if (filters !== sanitizeSearchFilter(tableFilterRef.value)) {
    applyFilters(filters);
  } else {
    // 与当前筛选词一致时不动输入框（可能有更新的输入），但地址栏仍要写回
    syncFiltersToRoute();
  }
}

watch(
  () => route.query,
  (newParams, oldParams) => {
    const snapshotId = getRouteSnapshot(newParams.snapshot);
    const snapshotChanged = snapshotId !== undefined && snapshotId !== getRouteSnapshot(oldParams?.snapshot);

    if (snapshotId) {
      // 筛选词写回地址栏时 snapshot 不变，此时不必重复加载快照
      if (snapshotChanged) {
        metadataStore
          .getSearchSnapshotData(snapshotId)
          .then((data) => {
            if (data) {
              runtimeStore.search = { ...data, snapshot: snapshotId };
            }
            // 如果启用了快速站点筛选，则重置一下筛选器，以防止快速站点筛选中无站点数据
            if (configStore.searchEntity.quickSiteFilter) {
              buildAdvanceItemPropsFn();
            }
          })
          .catch(() => {});
      }
    } else {
      // flush 是 Topbar 等组件留下的一次性强制搜索信号：只要这次跳转带了它就重新搜索，哪怕 search / plan 没变。
      // 搜索触发后在下方把它从地址栏清掉，下一次带 flush 的跳转才会再次触发
      if (
        newParams.flush ||
        (newParams.search && newParams.search != oldParams?.search) ||
        (newParams.plan && newParams.plan != oldParams?.plan)
      ) {
        // 清理已选择项 （ #622 ）
        tableSelectedRaw.value = [];
        // doSearch 会自动处理过滤器重置
        doSearch((newParams.search as string) ?? "", (newParams.plan as string) ?? "default", true);
      }
    }

    // 搜索触发后把一次性的 flush 从地址栏清掉，下一次带 flush 的跳转才会再次触发
    if (newParams.flush) removeRouteFlush();

    const filters = getRouteFilters(routeFilters.value);
    if (filters !== undefined) {
      // 地址栏 filters 优先：分享 / 收藏的链接里可能同时带着快照与筛选词
      if (filters !== sanitizeSearchFilter(tableFilterRef.value)) {
        // 与当前筛选词一致时不动输入框：多半是写回地址栏引起的，此时输入框里可能有更新的输入
        applyFilters(filters);
      }
    } else if (snapshotChanged && snapshotId) {
      // 刚切到某个快照：交给快照里保存的筛选词（等 store 就绪后再判定）
      // noinspection JSIgnoredPromiseFromCall
      applySnapshotFilter(snapshotId).catch(() => {});
    } else {
      // 没带 filters：保持当前筛选词并写回地址栏
      syncFiltersToRoute();
    }
  },
  { immediate: true },
);

// 筛选词变化后写回地址栏；用防抖后的 tableFilterRef，避免输入过程中频繁 replace
watch(tableFilterRef, syncFiltersToRoute);

/**
 * 清 flush 的 replace 在途时可能被取消：vue-router 的 push 先登记目标、再判断是否重复导航，
 * 所以搜索刚触发就再按一次回车（同关键词 → 重复导航）会把正在进行的清理取消掉，flush 留在地址栏，
 * 之后同关键词的强制搜索全成了重复导航。重复导航不触发上面的 watch，在这里补清一次
 */
onScopeDispose(
  router.afterEach((_to, _from, failure) => {
    if (route.query.flush !== undefined && isNavigationFailure(failure, NavigationFailureType.duplicated)) {
      removeRouteFlush();
    }
  }),
);

const isSearchingParsed = ref<boolean>(searchQueue.isPaused);

function pauseSearchQueue() {
  console.log("pauseSearchQueue", searchQueue);
  searchQueue.pause();
  isSearchingParsed.value = true;
}

function startSearchQueue() {
  console.log("startSearchQueue", searchQueue);
  searchQueue.start();
  isSearchingParsed.value = false;
}

function cancelSearchQueue() {
  console.log("cancelSearchQueue", searchQueue);
  searchQueue.clear(); // 清空搜索队列
  // 将搜索队列中状态设置为跳过
  for (const key of Object.keys(runtimeStore.search.searchPlan)) {
    // @ts-ignore
    if (runtimeStore.search.searchPlan[key]!.status === EResultParseStatus.waiting) {
      // @ts-ignore
      runtimeStore.search.searchPlan[key]!.status = EResultParseStatus.passParse;
      // @ts-ignore
      runtimeStore.search.searchPlan[key]!.statusMsg = "i18n.userCancel";
    }
  }

  runtimeStore.search.isSearching = false;
}

const tableNonBooleanControlKey = ["maxTagCountBeforeGroup", "hiddenTagNames", "promotionDisplay", "titleDisplayMode"];

// 过滤出表格控制中非布尔类型的键
const filteredTableBooleanControlKeys = computed(() => {
  return Object.keys(configStore.searchEntifyControl).filter(
    (key) => tableNonBooleanControlKey.indexOf(key) === -1,
  ) as (keyof typeof configStore.searchEntifyControl)[];
});

const hiddenTagNamesText = computed({
  get: () => configStore.searchEntifyControl.hiddenTagNames.join("\n"),
  set: (val: string) => {
    configStore.searchEntifyControl.hiddenTagNames = val
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  },
});

// 相同大小种子分组色条（ #1411 ），len 为 8，按 size 升序循环，保证相邻分组不同色
const sizeGroupPalette = ["#F44336", "#2196F3", "#4CAF50", "#FF9800", "#9C27B0", "#00BCD4", "#8BC34A", "#795548"];

// sizeKey 以表格中实际展示的大小文本为准：web 解析出的 1.02 GiB 与 API 给出的 bytes 只要展示一致就会同组
const getSizeKey = (size?: number) => (size ? String(formatSize(size)) : "");

/**
 * 色条分组只依赖「表格当前显示的行」（ #1790 ）：VDataTable 不暴露内部 filteredItems，
 * 但会通过 update:currentItems 抛回当前页已筛选、已排序的 item（内部项，种子本体在 .raw 上），
 * 直接拿它分组即可，既不用自己再跑一遍 tableFilterFn，也天然与表格的筛选 / 排序 / 分页一致。
 * 作用域是「当前页」：翻页后颜色按该页的种子重新编号（同大小的种子在按大小排序时总是相邻，
 * 只有正好被页边界拆开的一对才拿不到同一种颜色）。
 */
const tableCurrentItems = shallowRef<ISearchResultTorrent[]>([]);

function updateTableCurrentItems(items: any[] = []) {
  tableCurrentItems.value = items.map((item) => item?.raw ?? item).filter(Boolean);
}

const sizeGroupColors = computed(() => {
  const colors = new Map<string, string>();
  const sortBy = configStore.tableBehavior.SearchEntity.sortBy;

  // 仅在开启开关且当前按大小排序时生效
  if (!configStore.searchEntifyControl.highlightSameSizeTorrent || !sortBy?.some((item) => item.key === "size")) {
    return colors;
  }

  // 只统计表格当前显示的行（ #1790 ）：否则筛选后相邻两行可能落到同一个颜色下标上，看起来像是
  // 「同大小」，反而失去了区分作用 —— 按当前可见的种子重新编号，相邻分组必然不同色
  const groups = new Map<string, { size: number; count: number }>();
  for (const item of tableCurrentItems.value) {
    if (!item.size) continue;
    const key = getSizeKey(item.size);
    const group = groups.get(key);
    if (group) {
      group.count++;
    } else {
      groups.set(key, { size: item.size, count: 1 });
    }
  }

  // 按 size 升序编号，且只有 count > 1 的分组才画出色条；色条下标只在这些「画得出来」的分组之间递增，
  // 这样筛选后相邻的两个分组一定不同色（ #1790 ）
  let colorIndex = 0;
  [...groups.entries()]
    .sort(([, a], [, b]) => a.size - b.size)
    .forEach(([key, { count }]) => {
      if (count > 1) colors.set(key, sizeGroupPalette[colorIndex++ % sizeGroupPalette.length]!);
    });

  return colors;
});

function sizeGroupRowProps({ item }: { item: ISearchResultTorrent }) {
  const color = sizeGroupColors.value.get(getSizeKey(item.size));
  return color ? { style: { "--ptd-size-group-color": color } } : {};
}

/**
 * 缓存每个种子的量系数：promoSortRaw 在排序时会被调用 O(n log n) 次，
 * 若每次都从 tags 反推（每条标签要跑一遍预定义正则），上万条结果时会直接把界面卡死。
 */
const volumeFactorCache = new WeakMap<ISearchResultTorrent, ReturnType<typeof getTorrentVolumeFactors>>();

function getCachedVolumeFactors(item: ISearchResultTorrent) {
  let factors = volumeFactorCache.get(item);
  if (!factors) {
    factors = getTorrentVolumeFactors(item);
    volumeFactorCache.set(item, factors);
  }
  return factors;
}

/**
 * 优惠列的排序：下载系数升序（免费在前），同系数时上传倍数高的在前。
 * 只有上传倍率、没有下载折扣的种子按「正常下载」参与排序（不能当成未知排到最后）。
 */
function promoSortRaw(a: ISearchResultTorrent, b: ISearchResultTorrent): number {
  const factorsA = getCachedVolumeFactors(a);
  const factorsB = getCachedVolumeFactors(b);

  const downloadA =
    factorsA.downloadVolumeFactor ??
    (factorsA.uploadVolumeFactor !== undefined && factorsA.uploadVolumeFactor !== 1 ? 1 : Number.POSITIVE_INFINITY);
  const downloadB =
    factorsB.downloadVolumeFactor ??
    (factorsB.uploadVolumeFactor !== undefined && factorsB.uploadVolumeFactor !== 1 ? 1 : Number.POSITIVE_INFINITY);

  if (downloadA !== downloadB) return downloadA - downloadB;

  return (factorsB.uploadVolumeFactor ?? 1) - (factorsA.uploadVolumeFactor ?? 1);
}

/**
 * 优惠列展示：与标签使用同一套「因子 → 标签」规则（promotionToTags）。
 * 这样只有上传倍率的种子（如 2xUp）也会显示出来，而不是被当成「无优惠」显示 -。
 */
function promoCellText(item: ISearchResultTorrent): string {
  const { downloadVolumeFactor, uploadVolumeFactor } = getCachedVolumeFactors(item);
  if (downloadVolumeFactor === undefined && uploadVolumeFactor === undefined) return "-";

  const text = promotionToTags(downloadVolumeFactor, uploadVolumeFactor)
    .map((tag) => tag.name)
    .join(" · ");
  return text || "-";
}

const { tableRef: fitTableRef, fittedHeaders, tableClass: fitTableClass } = useTableColumnFit(tableHeader);
</script>

<template>
  <v-alert type="info">
    <v-alert-title>
      <template v-if="runtimeStore.search.startAt === 0">
        {{ t("SearchEntity.index.alert.enterKeyword") }}
      </template>
      <template v-else>
        <template v-if="runtimeStore.search.isSearching">
          <template v-if="isSearchingParsed">
            {{ t("SearchEntity.index.alert.paused") }}
          </template>
          <template v-else>
            <template v-if="runtimeStore.search.searchResult.length > 0">
              {{ t("SearchEntity.index.alert.plan") }}
              [{{ metadataStore.getSearchSolutionName(runtimeStore.search.searchPlanKey) }}]，
              {{ t("SearchEntity.index.alert.keyword") }}
              [{{ runtimeStore.search.searchKey }}]，
              {{ t("SearchEntity.index.alert.searchProgress", [runtimeStore.search.searchResult.length]) }}
            </template>
            <template v-else>
              {{ t("SearchEntity.index.alert.searching") }}
            </template>
          </template>
        </template>
        <template v-else>
          <template v-if="runtimeStore.search.snapshot">
            {{ t("SearchEntity.index.alert.snapshot") }}
            [{{ metadataStore.snapshots[runtimeStore.search.snapshot].name }}]，
          </template>
          <template v-else>
            {{ t("SearchEntity.index.alert.plan") }}
            [{{ metadataStore.getSearchSolutionName(runtimeStore.search.searchPlanKey) }}]，
          </template>
          {{ t("SearchEntity.index.alert.keyword") }}
          [{{ runtimeStore.search.searchKey }}]，
          {{ t("SearchEntity.index.alert.results", [runtimeStore.search.searchResult.length]) }}
          {{ t("SearchEntity.index.alert.duration", [(runtimeStore.searchCostTime / 1000).toFixed(1)]) }}
        </template>

        <v-spacer />

        <v-btn
          :title="t('SearchEntity.index.alert.searchStatus')"
          class="mr-2 status-btn"
          color="primary"
          size="small"
          @click="showSearchStatusDialog = true"
        >
          <template v-if="searchPlanStatus.success > 0">
            <v-icon class="mr-1" icon="mdi-check" size="x-small" />{{ searchPlanStatus.success }}
          </template>
          <template v-if="searchPlanStatus.error > 0">
            <v-icon class="mr-1" color="amber" icon="mdi-alert" size="x-small" />{{ searchPlanStatus.error }}
          </template>
          <template v-if="searchPlanStatus.queued > 0">
            <v-icon class="mr-1" color="blue-grey" icon="mdi-clock" size="x-small" />{{ searchPlanStatus.queued }}
          </template>
        </v-btn>
      </template>
    </v-alert-title>
  </v-alert>
  <v-card :class="{ 'table-fixed-header-card': configStore.searchEntifyControl.fixedHeader }">
    <v-card-title>
      <v-row gap="0" class="ma-0">
        <!-- 不指定 size：Vuetify 4 下图标按钮为 (--v-btn-height + 12px) 的正方形（48 × 48），与 ActionTd 保持一致 -->
        <v-btn-group variant="text">
          <!-- 启动/暂停 搜索队列 -->
          <v-btn
            v-show="isSearchingParsed"
            :title="t('SearchEntity.index.action.start')"
            color="success"
            icon="mdi-play"
            @click="() => startSearchQueue()"
          />
          <v-btn
            v-show="!isSearchingParsed"
            :title="t('SearchEntity.index.action.pause')"
            color="success"
            icon="mdi-pause"
            @click="() => pauseSearchQueue()"
          />

          <!-- 取消/重试 搜索队列 -->
          <v-btn
            v-show="runtimeStore.search.isSearching"
            :title="t('SearchEntity.index.action.cancel')"
            color="red"
            icon="mdi-cancel"
            @click="cancelSearchQueue"
          />
          <v-btn
            v-show="!runtimeStore.search.isSearching"
            :disabled="isSearchingParsed"
            :title="t('SearchEntity.index.action.retry')"
            color="red"
            icon="mdi-sync"
            @click="() => doSearch(null as unknown as string, null as unknown as string, true)"
          />

          <!-- 重试失败的搜索 -->
          <v-btn
            :disabled="searchPlanStatus.error === 0"
            :title="t('SearchEntity.index.action.retryFailed')"
            color="amber"
            icon="mdi-sync-alert"
            @click="() => retrySearch()"
          />

          <v-divider vertical class="mx-2" />

          <!-- 创建搜索快照 -->
          <v-btn
            :disabled="runtimeStore.search.isSearching || runtimeStore.search.searchResult.length === 0"
            :title="t('SearchEntity.index.action.saveSnapshot')"
            color="cyan"
            icon="mdi-camera-plus"
            @click="showSaveSnapshotDialog = true"
          ></v-btn>
        </v-btn-group>

        <v-divider vertical class="mx-2" />

        <ActionTd :torrent-items="tableSelectedRaw" />

        <v-divider vertical class="mx-2" />

        <v-menu :close-on-content-click="false">
          <template v-slot:activator="{ props }">
            <v-btn-group variant="text">
              <v-btn
                :title="t('SearchEntity.index.action.displayPreferences')"
                color="blue"
                icon="mdi-cog"
                v-bind="props"
              />
            </v-btn-group>
          </template>
          <v-list>
            <v-list-item class="mb-1">
              <v-select
                v-model="configStore.searchEntifyControl.titleDisplayMode"
                :items="titleDisplayModeOptions"
                :label="t('SearchEntity.index.titleDisplayMode')"
                color="success"
                density="compact"
                hide-details
                @update:model-value="() => configStore.$save()"
              />
            </v-list-item>
            <v-list-item v-for="item in filteredTableBooleanControlKeys" :key="item" :value="item">
              <template v-slot:prepend>
                <v-list-item-action start class="ml-2">
                  <v-switch
                    v-model="configStore.searchEntifyControl[item]"
                    :label="`&nbsp;${t('SearchEntity.index.' + item)}`"
                    color="success"
                    density="compact"
                    hide-details
                    @click.stop
                    @update:model-value="() => configStore.$save()"
                  />
                </v-list-item-action>
              </template>
            </v-list-item>
            <v-list-item v-if="configStore.searchEntifyControl.showTorrentTag" class="mt-2">
              <v-textarea
                v-model="hiddenTagNamesText"
                :label="t('SetBase.searchEntity.hiddenTagNames')"
                hide-details
                clearable
                rows="5"
              />
            </v-list-item>
          </v-list>
        </v-menu>

        <v-combobox
          v-model="configStore.tableBehavior.SearchEntity.columns"
          :items="fullTableHeader"
          :return-object="false"
          chips
          class="table-header-filter-clear ml-1"
          density="compact"
          hide-details
          item-value="key"
          max-width="180"
          multiple
          prepend-inner-icon="mdi-filter-cog"
          @update:model-value="(v) => configStore.updateTableBehavior('SearchEntity', 'columns', v)"
        >
          <template #chip="{ item, index }">
            <v-chip v-if="index === 0">
              <span>{{ item.title }}</span>
            </v-chip>
            <span v-if="index === 1" class="text-grey text-body-small">
              (+{{ configStore.tableBehavior.SearchEntity.columns!.length - 1 }})
            </span>
          </template>
        </v-combobox>

        <v-spacer />
        <v-text-field
          v-model="tableWaitFilterRef"
          append-icon="mdi-magnify"
          clearable
          density="compact"
          hide-details
          :label="t('SearchEntity.index.filterLabel')"
          max-width="500"
          prepend-inner-icon="mdi-filter"
          single-line
          @click:prepend-inner="showAdvanceFilterGenerateDialog = true"
          @update:model-value="onFilterInput"
        />
      </v-row>
    </v-card-title>

    <v-card-text class="pt-2 pb-0">
      <!-- 站点筛选器、已选种子等提示信息 -->
      <QuickFilterNotice :selected-torrents="tableSelectedRaw" />

      <v-data-table
        ref="fitTableRef"
        :class="fitTableClass"
        id="ptd-search-entity-table"
        v-model="tableSelectedRaw"
        :custom-filter="tableFilterFn"
        :fixed-header="configStore.searchEntifyControl.fixedHeader"
        :filter-keys="['uniqueId'] /* 对每个item值只检索一次 */"
        :headers="fittedHeaders"
        :items="runtimeStore.search.searchResult"
        :items-per-page="configStore.tableBehavior.SearchEntity.itemsPerPage"
        :search="tableFilterRef"
        :sort-by="configStore.tableBehavior.SearchEntity.sortBy"
        class="search-entity-table table-stripe table-header-no-wrap"
        hover
        item-value="uniqueId"
        :multi-sort="configStore.enableTableMultiSort"
        :row-props="sizeGroupRowProps"
        show-select
        return-object
        @update:itemsPerPage="(v) => configStore.updateTableBehavior('SearchEntity', 'itemsPerPage', v)"
        @update:sortBy="(v) => configStore.updateTableBehavior('SearchEntity', 'sortBy', v)"
        @update:currentItems="updateTableCurrentItems"
      >
        <!-- 站点图标 -->
        <template #item.site="{ item }">
          <div class="d-flex flex-column align-center">
            <SiteFavicon :site-id="item.site" :size="configStore.searchEntifyControl.showSiteName ? 18 : 24" />
            <SiteName v-if="configStore.searchEntifyControl.showSiteName" :site-id="item.site" />
          </div>
        </template>

        <!-- 主标题，副标题，优惠及标签 -->
        <template #item.title="{ item }">
          <TorrentTitleTd :item="item" />
        </template>

        <!-- 优惠（下载量系数），默认隐藏，勾选后可按优惠排序 -->
        <template #item.downloadVolumeFactor="{ item }">
          <span class="text-no-wrap" :class="promoCellText(item) === '-' ? 'text-grey' : ''">
            {{ promoCellText(item) }}
          </span>
        </template>

        <!-- 种子大小，下载情况 -->
        <template #item.size="{ item }">
          <!-- Vuetify 4 的 v-container 已无 no-gutters 属性，v-row 间距也改用 flex gap，故用 pa-0 + gap="0" 还原紧凑布局 -->
          <v-container class="pa-0">
            <v-row gap="0">
              <v-col class="pa-0">
                <span class="t_size text-no-wrap">{{ formatSize(item.size ?? 0) }}</span>
              </v-col>
            </v-row>
            <v-row v-if="item.status && (item.status as ETorrentStatus) !== ETorrentStatus.unknown" gap="0">
              <v-col class="pa-0">
                <TorrentProcessTd :torrent="item"></TorrentProcessTd>
              </v-col>
            </v-row>
          </v-container>
        </template>

        <!-- 上传人数 -->
        <template #item.seeders="{ item }">
          <span class="t_seeders text-no-wrap">{{ item.seeders }}</span>
        </template>

        <!-- 下载人数 -->
        <template #item.leechers="{ item }">
          <span class="t_leechers text-no-wrap">{{ item.leechers }}</span>
        </template>

        <!-- 完成人数 -->
        <template #item.completed="{ item }">
          <span class="t_completed text-no-wrap">{{ item.completed }}</span>
        </template>

        <!-- 评论人数 -->
        <template #item.comments="{ item }">
          <span class="t_comments text-no-wrap">{{ item.comments }}</span>
        </template>

        <!-- 发布日期 -->
        <template #item.time="{ item }">
          <span class="t_time text-no-wrap" :title="item.time ? (formatDate(item.time) as string) : '-'">
            {{
              item.time
                ? configStore.searchEntifyControl.uploadAtFormatAsAlive
                  ? formatTimeAgo(item.time)
                  : formatDate(item.time)
                : "-"
            }}
          </span>
        </template>

        <!-- 其他操作 -->
        <template #item.action="{ item }">
          <ActionTd :torrent-items="[item]" density="compact" :show-keep-upload-btn="false" />
        </template>
      </v-data-table>
    </v-card-text>
  </v-card>

  <AdvanceFilterGenerateDialog v-model="showAdvanceFilterGenerateDialog" />
  <SearchStatusDialog v-model="showSearchStatusDialog" />
  <SaveSnapshotDialog v-model="showSaveSnapshotDialog" :filter="tableWaitFilterRef" />
</template>

<style scoped lang="scss">
#ptd-search-entity-table {
  :deep(td.v-data-table__td) {
    padding: 0 8px;
  }

  /* 相同大小种子的分组色条（ #1411 ），颜色由 row-props 写入的 --ptd-size-group-color 提供 */
  :deep(td.v-data-table__td--select-row) {
    position: relative;

    &::before {
      content: "";
      position: absolute;
      top: 4px;
      bottom: 4px;
      left: 1px;
      width: 3px;
      border-radius: 2px;
      background-color: var(--ptd-size-group-color, transparent);
    }
  }
}
</style>

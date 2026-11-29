<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { isEmpty } from "es-toolkit/compat";
import { getMediaServerIcon, type IMediaServerItem } from "@ptd/mediaServer";

import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";
import { useConfigStore } from "@/options/stores/config.ts";

import ItemInformationDialog from "./ItemInformationDialog.vue";
import MediaServerItemGrid from "./MediaServerItemGrid.vue";

import FilterChips from "@/options/components/FilterChips.vue";

import { doSearch, searchMediaServerIds } from "./utils.ts";

const { t } = useI18n();
const route = useRoute();
const configStore = useConfigStore();
const runtimeStore = useRuntimeStore();
const metadataStore = useMetadataStore();

// 切到别的 tab 再回来时组件会重建：路由里的搜索词优先，否则回填 store 里上一次实际搜索的词
const search = ref<string>((route.query.search as string) || runtimeStore.mediaServerSearch.searchKey || "");

const showItem = ref<IMediaServerItem | null>(null);
const showItemInformationDialog = ref<boolean>(false);

const hasMore = computed<boolean>(() =>
  isEmpty(runtimeStore.mediaServerSearch.searchStatus)
    ? true
    : Object.values(runtimeStore.mediaServerSearch.searchStatus).some((x) => x?.canLoadMore ?? true),
);

const mediaServerItems = computed<string[]>(() =>
  metadataStore.getEnabledMediaServers.map((mediaServer) => mediaServer.id),
);

// 已加载的结果保留在 store 中不丢弃，仅按当前筛选出的服务器决定显示哪些卡片
const filteredSearchResult = computed(() =>
  runtimeStore.mediaServerSearch.searchResult.filter((item) => searchMediaServerIds.value.includes(item.server)),
);

function showItemInformation(item: IMediaServerItem) {
  showItem.value = item;
  showItemInformationDialog.value = true;
}

function onScroll() {
  // 当滚动到页面底部时加载更多
  if (
    configStore.mediaServerEntity.autoSearchMoreWhenScroll &&
    window.innerHeight + window.scrollY >= document.body.offsetHeight - 50 &&
    !runtimeStore.mediaServerSearch.isSearching &&
    hasMore.value
  ) {
    doSearch({ searchKey: search.value, loadMore: true });
  }
}

onMounted(async () => {
  if (configStore.mediaServerEntity.autoSearchWhenMount && runtimeStore.mediaServerSearch.searchResult.length === 0) {
    // noinspection ES6MissingAwait
    doSearch({ searchKey: search.value });
  }
});
</script>

<template>
  <!-- 与其余三个窗口一致：内容直接铺在 tab 容器里，不再套一层 v-card -->
  <div v-scroll="onScroll">
    <div class="mb-2">
      <v-row class="ma-0 align-center">
        <!-- 媒体服务器筛选器 -->
        <FilterChips
          v-model="searchMediaServerIds"
          :all-label="t('MediaServer.serverFilter.all')"
          all-icon="mdi-server"
          :items="mediaServerItems"
          class="mr-2"
          multiple
        >
          <template #chip="{ item }">
            <v-avatar :image="getMediaServerIcon(metadataStore.mediaServers[item].type)" class="mr-1" size="18" />
            {{ metadataStore.mediaServers[item].name }}
          </template>
        </FilterChips>

        <v-spacer />

        <v-text-field
          v-model="search"
          :loading="runtimeStore.mediaServerSearch.isSearching"
          append-icon="mdi-magnify"
          clearable
          density="compact"
          hide-details
          max-width="500"
          :placeholder="t('MediaServer.searchPlaceholder')"
          @keyup.enter="() => doSearch({ searchKey: search })"
          @click:append="() => doSearch({ searchKey: search })"
        />
      </v-row>
    </div>

    <!--  瀑布流形式展示媒体服务器搜索结果 -->
    <MediaServerItemGrid
      v-if="filteredSearchResult.length > 0"
      :items="filteredSearchResult"
      show-server
      @detail="showItemInformation"
    />
    <div v-else class="d-flex justify-center text-body-large">{{ t("MediaServer.noItems") }}</div>

    <!-- TODO 点击加载更多 -->
    <div class="d-flex justify-center my-2">
      <v-btn
        :disabled="!hasMore"
        :loading="runtimeStore.mediaServerSearch.isSearching"
        @click="() => doSearch({ searchKey: search, loadMore: true })"
      >
        {{ t("MediaServer.loadMore") }}
      </v-btn>
    </div>
  </div>

  <ItemInformationDialog v-model="showItemInformationDialog" :item="showItem as IMediaServerItem" />
</template>

<script lang="ts" setup>
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useDisplay } from "vuetify";
import { useRoute, useRouter } from "vue-router";
import { useStorage } from "@vueuse/core";

import { useConfigStore } from "@/options/stores/config.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";

import { siteMetadataIndex } from "@ptd/site/metadataIndex";
import { REPO_URL } from "~/helper";
import SiteFavicon from "@/options/components/SiteFavicon/Index.vue";
import SiteName from "@/options/components/SiteName.vue";
import RecommendationMenu from "./RecommendationMenu.vue";

const route = useRoute();
const router = useRouter();
const display = useDisplay();
const isNavBarOpen = useStorage("isNavBarOpen", true);
const { t } = useI18n();

const configStore = useConfigStore();
const metadataStore = useMetadataStore();
const runtimeStore = useRuntimeStore();

const appendMenu = computed<Array<{ title: string; icon: string; [str: string]: any }>>(() => [
  { title: t("layout.header.home"), icon: "mdi-home", href: REPO_URL },
  { title: t("layout.header.wiki"), icon: "mdi-help-circle", href: `${REPO_URL}/wiki` },
]);

// 初值用 null 而不是空串：VCombobox 会把 `""` 包成 `[""]` 并视为 dirty，
// 从而隐藏 placeholder，小屏幕下顶栏就只剩一个看不见输入框的空白区域。
const searchKey = ref<string | null>(null);
const searchPlanKey = ref<string>("default");

// 当前搜索方案的显示名：小屏幕下按钮只显示图标，名称放进 title 提示
const searchPlanLabel = computed(() =>
  searchPlanKey.value === "default"
    ? t("layout.header.searchPlan.default")
    : metadataStore.getSearchSolutionName(searchPlanKey.value),
);

const searchPlans = computed(() =>
  metadataStore.getSearchSolutions
    .filter((x) => !!x.enabled) // 过滤掉未启用的搜索方案
    .sort((a, b) => b.sort - a.sort) // 按照 sort 降序排序
    .map((x) => ({
      id: x.id,
      name: x.name,
    })),
);

/**
 * 单个站点搜索方案中可搜索的站点ID列表。
 * 过滤条件为 allowSearch 开启 且 非 isOffline 且 站点定义非 isDead，
 * 与 getSiteDefaultSearchSolution 的过滤条件（isOffline || isDead 不返回搜索方案）相比，
 * 额外排除了未开启搜索的站点（与原菜单项的 allowSearch 判断保持一致）。
 * refs: https://github.com/pt-plugins/PT-depiler/issues/1083
 *
 * 只需要 isDead，所以直接查构建期轻量索引：这里是 immediate + deep watch，
 * 原来每触发一次就要为每个已添加站点解析一遍完整站点定义。
 */
const singleSearchSiteIds = ref<string[]>([]);

function refreshSingleSearchSiteIds() {
  singleSearchSiteIds.value = metadataStore.getSortedAddedSites
    .filter((siteUserConfig) => (siteUserConfig.allowSearch ?? false) && !siteUserConfig.isOffline)
    .filter((siteUserConfig) => !siteMetadataIndex[siteUserConfig.id]?.isDead)
    .map((siteUserConfig) => siteUserConfig.id);
}

// 监听整个已添加站点配置（而非仅ID列表），使站点编辑器中切换 allowSearch/isOffline 后菜单同步刷新
watch(() => metadataStore.getAddedSites, refreshSingleSearchSiteIds, { immediate: true, deep: true });

function startSearchEntity() {
  router.push({
    name: "SearchEntity",
    query: {
      search: searchKey.value,
      plan: searchPlanKey.value,
      flush: 1,
    },
  });
}

function searchRecommendation(title: string) {
  searchKey.value = title;
  startSearchEntity();
}

watch(
  () => route.query,
  (newQuery) => {
    if (newQuery?.search && (newQuery.search as string) !== searchKey.value) {
      searchKey.value = newQuery.search as string;
    }
    if (newQuery?.plan && (newQuery.plan as string) !== searchPlanKey.value) {
      searchPlanKey.value = newQuery.plan as string;
    }
  },
);

function updateNavBarOpenStatus() {
  isNavBarOpen.value = !isNavBarOpen.value;
}
</script>

<template>
  <v-app-bar id="ptd-topbar" color="amber">
    <template #prepend>
      <v-app-bar-nav-icon :title="t('layout.header.navBarTip')" variant="text" @click="updateNavBarOpenStatus">
        <template v-if="display.smAndUp.value">
          <v-icon icon="$menu"></v-icon>
        </template>
        <template v-else>
          <v-img inline src="/icons/logo/64.png" width="24"></v-img>
        </template>
      </v-app-bar-nav-icon>
    </template>

    <v-app-bar-title v-show="display.smAndUp.value" ref="titleTarget" style="min-width: 120px; max-width: 160px">
      <v-img inline src="/icons/logo/64.png" width="24"></v-img>
      {{ t("manifest.extName") }}
    </v-app-bar-title>

    <!-- 搜索输入框 -->
    <v-combobox
      v-model="searchKey"
      :placeholder="t('layout.header.searchTip')"
      class="ptd-search-input"
      clearable
      enterkeyhint="search"
      hide-details
      type="search"
      @keyup.enter="startSearchEntity"
    >
      <template #append>
        <!-- 搜索按键 -->
        <v-btn
          :disabled="runtimeStore.search.isSearching"
          icon="mdi-magnify"
          :title="t('common.search')"
          @click="startSearchEntity"
        />
      </template>

      <template #append-inner>
        <RecommendationMenu
          v-if="configStore.searchEntity.showHotRecommendations && !display.xs.value"
          :disabled="runtimeStore.search.isSearching"
          @search="searchRecommendation"
        />
      </template>

      <template #prepend-inner>
        <!-- 搜索方案选择框：小屏幕下收成图标按钮，避免挤占输入框 -->
        <v-menu>
          <template v-slot:activator="{ props }">
            <v-btn
              v-bind="props"
              color="primary"
              :icon="display.xs.value"
              :size="display.xs.value ? 'small' : 'default'"
              :title="searchPlanLabel"
            >
              <template v-if="display.xs.value">
                <v-icon icon="mdi-tune-variant" />
              </template>
              <template v-else>{{ searchPlanLabel }}</template>
            </v-btn>
          </template>
          <v-list>
            <!-- 默认搜索方案 -->
            <v-list-item
              :subtitle="
                '<' +
                (metadataStore.defaultSolutionId !== 'default'
                  ? metadataStore.getSearchSolutionName(metadataStore.defaultSolutionId)
                  : t('layout.header.searchPlan.all')) +
                '>'
              "
              :title="t('layout.header.searchPlan.default')"
              @click="() => (searchPlanKey = 'default')"
            />

            <!-- 全部站点搜索方案（仅当默认搜索不是全部站点时出现） -->
            <template v-if="metadataStore.defaultSolutionId !== 'default'">
              <v-list-item
                :title="t('layout.header.searchPlan.all')"
                @click="() => (searchPlanKey = 'all')"
              ></v-list-item>
            </template>

            <!-- 单个站点搜索方案 -->
            <v-list-item
              v-if="configStore.searchEntity.allowSingleSiteSearch"
              :title="t('layout.header.searchPlan.singleSite')"
            >
              <template v-slot:append>
                <v-icon icon="mdi-menu-right" size="x-small"></v-icon>
              </template>

              <v-menu
                :open-on-focus="false"
                open-on-hover
                :open-on-click="display.mobile.value"
                activator="parent"
                submenu
              >
                <v-list>
                  <template v-for="siteMetadata in metadataStore.getSortedAddedSites" :key="siteMetadata.id">
                    <v-list-item
                      v-if="singleSearchSiteIds.includes(siteMetadata.id)"
                      @click="() => (searchPlanKey = `site:${siteMetadata.id}`)"
                    >
                      <template #prepend>
                        <SiteFavicon :site-id="siteMetadata.id" />
                      </template>
                      <SiteName :class="['v-list-item-title', 'ml-2']" :site-id="siteMetadata.id" tag="span" />
                    </v-list-item>
                  </template>
                </v-list>
              </v-menu>
            </v-list-item>

            <v-divider />

            <!-- 用户自定义的搜索方案列表 -->
            <v-list-item v-for="item in searchPlans" :key="item.id" @click="() => (searchPlanKey = item.id)">
              <v-list-item-title>{{ metadataStore.getSearchSolutionName(item.id) }}</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </template>
    </v-combobox>

    <v-spacer v-if="display.smAndUp.value" />

    <template #append>
      <template v-if="!display.mdAndDown.value">
        <!-- 处于大屏幕，完整显示所有btn -->
        <v-btn
          v-for="(append, index) in appendMenu"
          :key="index"
          v-bind.prop="append.prop"
          :append-icon="append.icon"
          :href="append.href"
          :title="append.title"
          rel="noopener noreferrer nofollow"
          size="large"
          target="_blank"
          variant="text"
        >
          <span class="ml-1">{{ append.title }}</span>
        </v-btn>
      </template>

      <template v-else>
        <!-- 处于小屏幕，只显示点，btn以menu列表形式展示 -->
        <v-menu>
          <template #activator="{ props }">
            <v-btn :title="t('layout.header.expand')" v-bind="props" icon="mdi-dots-vertical" variant="text" />
          </template>

          <v-list>
            <v-list-item
              v-for="(item, index) in appendMenu"
              :key="index"
              :href="item.href"
              :prepend-icon="item.icon"
              :title="item.title"
              variant="text"
              rel="noopener noreferrer nofollow"
              size="large"
              class="menu-item list-item-none-spacer"
              target="_blank"
            />
          </v-list>
        </v-menu>
      </template>
    </template>
  </v-app-bar>
</template>

<style scoped lang="scss">
.menu-item:deep(.v-list-item__prepend > .v-icon) {
  margin-inline-end: 16px;
}

.ptd-search-input:deep(.v-input__append) {
  padding-top: 4px;
}

/* 桌面端：以 300px 为基准宽度，随顶栏剩余空间伸缩（Vuetify 的 .v-input 默认就是 flex: 1 1 auto）。
 * #1754 合并时这里写成了 flex: 0 1 300px + max-width: 300px，宽屏下搜索框被钉死在 300px，
 * 扣掉左侧搜索方案按钮、热门推荐和搜索按钮后，真正能输入文字的宽度只剩一百来像素。
 * 上限 640px，避免超宽屏下拉成一条过长的输入框。 */
.ptd-search-input {
  max-width: 640px;
  flex: 1 1 300px;
}

/* 小屏幕（手机 / 竖屏平板）：占满剩余空间，避免与标题、右侧按钮共同溢出顶栏。 */
@media (max-width: 839.98px) {
  .ptd-search-input {
    max-width: 400px;
    min-width: 0;
    flex: 1 1 auto;
    margin-inline: 8px;
  }
}
</style>

import { computed, ref } from "vue";
import { uniq } from "es-toolkit";
import { getSite as createSiteInstance } from "@ptd/site";

import { useMetadataStore } from "@/options/stores/metadata.ts";

import SocialSitePage from "./pages/SocialSitePage.vue";
import SiteListPage from "./pages/SiteListPage.vue";
import SiteDetailPage from "./pages/SiteDetailPage.vue";
import { siteInstance, type IPtdData } from "./utils.ts";

export type TPageType = "unknown" | "social" | "list" | "detail";

export const pageType = ref<TPageType>("unknown");

/**
 * 使用 动态组件 的方式来为 content-script 实现一个简单的路由系统
 *
 * 单独放在这里（而不是 utils.ts）是为了打断循环依赖：
 * 页面组件需要从 utils.ts 取 `doKeywordSearch` 等工具，若 utils.ts 再反过来 import 页面，
 * 就会形成 `utils → pages → utils` 的环（import/no-cycle）。
 *
 * refs: https://cn.vuejs.org/guide/scaling-up/routing.html#simple-routing-from-scratch
 */
const routes: Record<TPageType, any> = {
  unknown: "div",
  social: SocialSitePage,
  list: SiteListPage,
  detail: SiteDetailPage,
};

export const currentView = computed(() => {
  return routes[pageType.value ?? "unknown"];
});

/**
 * 根据当前页面的地址与站点定义，推断 content-script 应该渲染哪一类页面。
 * 会顺带把命中的站点实例写入 `siteInstance`（页面组件从这里取）。
 */
export async function updatePageType(ptdData: IPtdData = {}) {
  const metadataStore = useMetadataStore();

  pageType.value = "unknown"; // 重置为 unknown
  const url = location.href;

  if (ptdData.socialSite) {
    pageType.value = "social";
  } else if (ptdData.siteId) {
    const siteConfig = await metadataStore.getSiteUserConfig(ptdData.siteId);
    siteInstance.value = await createSiteInstance(ptdData.siteId, siteConfig);

    if (siteInstance.value) {
      const metadata = siteInstance.value.metadata;

      // 首先判断是否为 list 页面
      let listUrlPatterns = [];
      if (metadata.list && metadata.list.length > 0) {
        listUrlPatterns = metadata.list.flatMap((item) => item.urlPattern ?? []).filter(Boolean);
      } else {
        listUrlPatterns = uniq([
          ...(metadata.search?.requestConfig?.url ? [metadata.search.requestConfig.url] : []),
          ...(Object.values(metadata.searchEntry ?? {}).map((entry) => entry.requestConfig?.url) ?? []),
        ]).filter(Boolean);
      }

      const excludeListUrlPatterns =
        metadata.list?.flatMap((item) => item.excludeUrlPattern ?? []).filter(Boolean) ?? [];

      if (
        listUrlPatterns.some((pattern) => new RegExp(pattern!, "i").test(url)) &&
        !excludeListUrlPatterns.some((pattern) => new RegExp(pattern!, "i").test(url))
      ) {
        pageType.value = "list";
      } else {
        // 如果不是 list 页面，再判断是否为 detail 页面
        let detailUrlPatterns = metadata.detail?.urlPattern ?? [];

        if (detailUrlPatterns.some((pattern) => new RegExp(pattern, "i").test(url))) {
          pageType.value = "detail";
        }
      }
    }
  }
}

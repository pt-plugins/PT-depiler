import { computed } from "vue";

import SocialSitePage from "./pages/SocialSitePage.vue";
import SiteListPage from "./pages/SiteListPage.vue";
import SiteDetailPage from "./pages/SiteDetailPage.vue";
import { pageType } from "./utils.ts";

export type TPageType = "unknown" | "social" | "list" | "detail";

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

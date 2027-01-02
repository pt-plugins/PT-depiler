/**
 *  引入 shadow DOM 的隔离样式
 *  Vuetify 的基础样式与组件样式都在 /pt-depiler.css 中，由下方 <link> 引入（不要再内联一份，见下）
 */
import appCss from "./app.css?inline";

import { createApp } from "vue";

import App from "./App.vue";
import { PTD_DATA_KEY } from "./injectionKeys.ts";
import { updatePageType } from "./page.ts";
import type { IPtdData } from "./utils.ts";
import { piniaInstance as pinia } from "@/options/plugins/pinia.ts";
import { i18nInstance as i18n } from "@/options/plugins/i18n.ts";
import { vuetifyInstance as vuetify } from "@/options/plugins/vuetify.ts";

const STANDARD_ROOT_FONT_SIZE = 16;
const REM_UNIT_REGEX = /(?<![\w-])(\d*\.?\d+)rem\b/gi;

let normalizedBuildCssCache: string | null = null;

/**
 * Shadow DOM 内的 `rem` 单位始终按宿主文档 `<html>` 的 font-size 计算。
 * UNIT3D 等架构会将 `html { font-size: 10px }`（62.5%），导致 Vuetify 依赖 16px 基准的 `rem` 样式整体缩小为 62.5%。
 * 当检测到宿主根字号偏离 16px 时，将样式表中的 `rem` 转换为以 16px 为基准的 `px`，在不改动宿主页面的前提下还原正常字号与间距。
 */
function normalizeRemToPx(css: string): string {
  return css.replace(REM_UNIT_REGEX, (_, value: string) => {
    const px = Number((parseFloat(value) * STANDARD_ROOT_FONT_SIZE).toFixed(4));
    return `${px}px`;
  });
}

function shouldNormalizeRem(document: Document): boolean {
  try {
    const rootFontSize = parseFloat(window.getComputedStyle(document.documentElement).fontSize);
    return Number.isFinite(rootFontSize) && Math.abs(rootFontSize - STANDARD_ROOT_FONT_SIZE) > 0.5;
  } catch {
    return false;
  }
}

export function mountApp(document: Document, data: IPtdData = {}) {
  const needsRemNormalization = shouldNormalizeRem(document);
  const processShadowCss = (css: string) => {
    const hostScoped = css.replaceAll(":root", ":host");
    return needsRemNormalization ? normalizeRemToPx(hostScoped) : hostScoped;
  };

  // 检查站点原来有没有 vuetify 的样式，如果有，则缓存其内容以便于我们的Vuetify挂载后恢复其内容
  const siteVuetifyThemePer = document.querySelector("#vuetify-theme-stylesheet");
  const hasSiteVuetifyThemePre = siteVuetifyThemePer !== null && siteVuetifyThemePer instanceof HTMLLinkElement;
  const siteVuetifyThemePerContent = hasSiteVuetifyThemePre ? siteVuetifyThemePer.textContent || "" : "";

  // 创建一个全局的 div 并挂载到 body 中，作为 shadow DOM 的挂载点
  const contentRoot = document.createElement("div");
  const shadowRoot = contentRoot.attachShadow({ mode: "closed" });

  // 将 css 的样式添加到 shadow DOM 中
  //
  // 这里只内联 app.css（shadow DOM 的 `all: initial` 隔离 + common.scss，编译后约 1KB）：
  // 它是唯一「pt-depiler.css 里没有」的部分。**不要**再把 styles/vuetify/styles.scss 内联进来 ——
  // 那份 Vuetify 基础样式（本仓实测 196,288 字符 ≈ 192 KB）已经完整包含在 pt-depiler.css 中
  // （上面是 pt-depiler.css 的子串），内联一份等于让同一份 CSS 既进 cs-app.js 又在同一个 shadow root
  // 里被应用两次；content-script 每次挂载都要多解析/应用这 ~192 KB。
  // （`:root` → `:host` 的重写对当前 app.css 是空操作，保留是为了以后 common.scss 里若出现 `:root` 时仍然正确。）
  const baseStyleElement = document.createElement("style");
  baseStyleElement.id = "ptd-content-script-style-base";
  baseStyleElement.textContent = processShadowCss(appCss);
  shadowRoot.appendChild(baseStyleElement);

  // 使用 FontFace API方法 添加 mdi 的样式
  new FontFace(
    "Material Design Icons For PTD",
    `url("${chrome.runtime.getURL("/lib/mdi/webfont.woff2")}") format("woff2")`,
    {
      weight: "normal",
      style: "normal",
      stretch: "normal",
    },
  )
    .load()
    .then((font) => {
      document.fonts.add(font); // 将mdi字体添加到Document中
      const mdiCssElement = document.createElement("link");
      mdiCssElement.id = "ptd-content-script-style-mdi";
      mdiCssElement.rel = "stylesheet";
      mdiCssElement.href = chrome.runtime.getURL("lib/mdi/icons.css");
      shadowRoot.appendChild(mdiCssElement);
    })
    .catch(() => {});

  // 将构造过程中产生的样式 pt-depiler.css 添加到 shadow DOM 中
  // （cssCodeSplit=false 后全量样式合并为该单一文件——动态 import 不会自动加载
  //   css 分片，页面上下文需按固定地址显式引入）
  const buildCssUrl = chrome.runtime.getURL("pt-depiler.css");
  if (needsRemNormalization) {
    const buildStyleElement = document.createElement("style");
    buildStyleElement.id = "ptd-content-script-style-build";
    shadowRoot.appendChild(buildStyleElement);

    if (normalizedBuildCssCache !== null) {
      buildStyleElement.textContent = normalizedBuildCssCache;
    } else {
      fetch(buildCssUrl)
        .then((res) => res.text())
        .then((cssText) => {
          normalizedBuildCssCache = normalizeRemToPx(cssText);
          buildStyleElement.textContent = normalizedBuildCssCache;
        })
        .catch(() => {
          const fallbackLink = document.createElement("link");
          fallbackLink.id = "ptd-content-script-style-build";
          fallbackLink.rel = "stylesheet";
          fallbackLink.href = buildCssUrl;
          buildStyleElement.replaceWith(fallbackLink);
        });
    }
  } else {
    const buildStyleElement = document.createElement("link");
    buildStyleElement.id = "ptd-content-script-style-build";
    buildStyleElement.rel = "stylesheet";
    buildStyleElement.href = buildCssUrl;
    shadowRoot.appendChild(buildStyleElement);
  }

  // 在 shadow DOM 中创建一个 html 作为所有元素的容器
  const appMountElement = document.createElement("div");
  appMountElement.id = "ptd-content-script-app";
  shadowRoot.appendChild(appMountElement);

  // 插入到页面中
  document.body.append(contentRoot);

  // 挂载 Vue 应用
  const app = createApp(App).use(pinia).use(i18n).use(vuetify);
  app.provide(PTD_DATA_KEY, data); // 提供数据给 Vue 应用
  app.mount(appMountElement);

  // 此时 vuetify 已挂载了我们的主题样式，需要移动到shadow Dom中以免影响网站样式
  const vuetifyTheme = document.querySelector("#vuetify-theme-stylesheet");
  if (vuetifyTheme) {
    const styleContent = vuetifyTheme.textContent || "";
    const vuetifyThemeStylesheet = document.createElement("style");
    vuetifyThemeStylesheet.id = "ptd-content-script-style-vuetify-theme-stylesheet"; // 设置 id 以便于后续查找
    vuetifyThemeStylesheet.textContent = processShadowCss(styleContent);
    shadowRoot.appendChild(vuetifyThemeStylesheet); // 克隆并添加 Vuetify 的主题样式到 shadow DOM 中

    if (hasSiteVuetifyThemePre) {
      vuetifyTheme.textContent = siteVuetifyThemePerContent; // 如果有预先存在的 vuetify 主题样式，则将其内容替换为站点的主题样式
    } else {
      vuetifyTheme.remove(); // 移除页面中的 vuetify 主题样式
    }
  }

  // 防止某些网站动态修改 body，从而移除我们的 contentRoot，因此使用 MutationObserver 监听 body 的变化
  // 一旦发现 contentRoot 被移除，则重新挂载应用
  //
  // 顺带在这里比对地址：SPA 站（Vue / React）在同一份文档里换路由时不会重新注入 content script，
  // 侧边栏会一直挂着上一个页面的按钮组（例如从列表页进详情页还显示「高级列表」）。content script 与页面
  // 分属两个 JS 世界，改不了页面的 history.pushState，只能靠 location.href 的变化察觉路由切换，
  // 这里借已有的 DOM 变动回调顺带比较一次，不额外起定时器。
  let lastHref = document.location.href;
  const mutationObserver = new MutationObserver(() => {
    if (document.location.href !== lastHref) {
      lastHref = document.location.href;
      updatePageType(data).catch(() => {});
    }

    if (!document.body.contains(contentRoot)) {
      console.debug("[PTD] Content root removed from body, remounting app...");
      app.unmount();
      mutationObserver.disconnect();
      mountApp(document, data);
    }
  });

  mutationObserver.observe(document, { childList: true, subtree: true });

  return { contentRoot, shadowRoot, appMountElement, app };
}

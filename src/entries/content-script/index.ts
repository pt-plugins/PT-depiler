// This file is the entry point for the content script
//
// 此入口应保持轻量（仅做"当前页面是否需要挂载"的判断），
// 重资源（Vue/Vuetify/站点包）都在多页构建的 assets/cs-app.js 中按需加载；
// 「该页面属于哪类、是否注入」由 SW 侧的 matchContentScriptPage 一条消息统一裁决
// （社交站点的轻量正则匹配也由 SW 直接完成，避免把 social 包打进引导或再经 offscreen 转发，见 issue #1467）。

import { sendMessage } from "@/messages.ts";

async function loadApp(props: Parameters<(typeof import("./app/init.ts"))["mountApp"]>[1]) {
  // 运行时从扩展包内加载多页构建产出的 ESM 入口（assets/cs-app.js，固定文件名），
  // @vite-ignore 阻止本入口（IIFE 单文件构建）将 app 静态打进引导
  const appUrl = chrome.runtime.getURL("assets/cs-app.js");
  console.debug("[PTD] loading app from", appUrl);
  const { mountApp } = (await import(/* @vite-ignore */ appUrl)) as typeof import("./app/init.ts");
  console.debug("[PTD] app module loaded");
  await mountApp(document, props);
  console.debug("[PTD] app mounted");
}

sendMessage("matchContentScriptPage", window.location.href)
  .then(async (match) => {
    if (!match) {
      return; // 当前页面不需要注入（全局关闭 / 未命中所属站点 / 用户单独关闭了该页面类型）
    }

    if (match.type === "social") {
      console.debug(`[PTD] Social site detected: ${match.socialSite}, loading app...`);
      await loadApp({ socialSite: match.socialSite, position: match.position });
      return;
    }

    console.debug(`[PTD] host found for site: ${match.siteId}, loading app...`);
    await loadApp({ siteId: match.siteId, position: match.position });
  })
  .catch(() => {});

import { onMessage } from "@/messages.ts";
import { extStorage } from "@/storage.ts";
import { stringifyQuery } from "@ptd/utils/url.ts";
import { getHostFromUrl } from "@ptd/site/utils/html.ts"; // 同 contextMenus：不能用 @ptd/site 主入口，会导致 sw 无法加载
import type { IConfigPiniaStorageSchema } from "@/shared/types.ts";

const optionsPagePath = "/src/entries/options/index.html";
// tabs.query 的 url 匹配不包含 hash（vue-router 路由），因此该 pattern 会命中 options 页面的任意路由
const optionsPageUrlPattern = chrome.runtime.getURL(optionsPagePath) + "*";

/**
 * 记录 openOptionsPage 最后打开的 options 标签页 id，用于「复用标签页」时定位。
 * 使用 chrome.storage.session（随浏览器会话存续，不随 SW 挂起丢失，也不持久化到磁盘）；
 * 若浏览器不支持（理论上 Chrome 102+/Firefox 115+ 均支持）则静默退化为无法定位。
 */
async function getTrackedOptionsTabId(): Promise<number | undefined> {
  try {
    const { optionsTabId } = (await chrome.storage.session.get("optionsTabId")) as { optionsTabId?: number };
    return optionsTabId;
  } catch {
    return undefined;
  }
}

async function trackOptionsTabId(tabId: number | undefined) {
  try {
    if (tabId === undefined) {
      await chrome.storage.session.remove("optionsTabId");
    } else {
      await chrome.storage.session.set({ optionsTabId: tabId });
    }
  } catch {
    // chrome.storage.session 不可用时忽略
  }
}

/** 将标签页导航到目标地址，并激活该标签页及其所在窗口 */
async function activateTab(tab: chrome.tabs.Tab, targetUrl: string) {
  await chrome.tabs.update(tab.id!, { url: targetUrl, active: true });
  try {
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    // 窗口可能已被关闭
  }
}

export async function openOptionsPage(url?: string | { path: string; query?: Record<string, any> }) {
  if (url && typeof url !== "string") {
    url = url.path + (url.query ? "?" + stringifyQuery(url.query) : "");
  }
  url ??= "/";

  const targetUrl = optionsPagePath + "#" + url;

  const configStore = ((await extStorage.getItem("config")) ?? {}) as Partial<IConfigPiniaStorageSchema>;

  // 仅对搜索结果页启用复用，避免「劫持」用户开着的其他插件页面（如设置页）
  const isSearchPageUrl = targetUrl.startsWith(optionsPagePath + "#/search-entity");
  if (configStore?.searchEntity?.reuseSearchTab === true && isSearchPageUrl) {
    // 方式一：按 URL 匹配已有 options 页面标签页。Firefox 完整支持；Chrome 在较新版本中
    // 也已允许无 tabs 权限时查看自身页面 url（见 w3c/webextensions#1027），旧版会返回空列表。
    let matchedTabs: chrome.tabs.Tab[] = [];
    try {
      matchedTabs = await chrome.tabs.query({ url: optionsPageUrlPattern });
    } catch {
      // 保守处理：匹配失败视作未找到
    }

    // 优先复用已处于搜索页的标签页，其次为激活中的 options 页面标签页
    const searchPageTab = matchedTabs.find((tab) => tab.url?.includes("#/search-entity"));
    const matchedTab = searchPageTab ?? matchedTabs.find((tab) => tab.active) ?? matchedTabs[0];

    if (matchedTab?.id !== undefined) {
      await trackOptionsTabId(matchedTab.id);
      await activateTab(matchedTab, targetUrl);
      return;
    }

    // 方式二：回退到我们记录的标签页 id（覆盖旧版 Chrome 中按 URL 匹配失效的情况）
    const trackedTabId = await getTrackedOptionsTabId();
    if (trackedTabId !== undefined) {
      try {
        const trackedTab = await chrome.tabs.get(trackedTabId);
        // tab.url 仅在权限可见时返回；可见但已不是本插件页面时，说明该标签页被用户挪作他用，不再复用
        if (!trackedTab.url || trackedTab.url.includes(optionsPagePath)) {
          await activateTab(trackedTab, targetUrl);
          return;
        }
      } catch {
        await trackOptionsTabId(undefined); // 标签页已不存在，清理记录
      }
    }
  }

  const newTab = await chrome.tabs.create({ url: targetUrl });
  if (newTab?.id !== undefined) {
    await trackOptionsTabId(newTab.id);
  }
}

onMessage("openOptionsPage", async ({ data: url }) => {
  openOptionsPage(url);
});

onMessage("downloadFile", async ({ data: downloadOptions }) => {
  return await chrome.downloads.download(downloadOptions);
});

// @ts-ignore
onMessage("getExtStorage", async ({ data: key }) => {
  return await extStorage.getItem(key);
});

onMessage("setExtStorage", async ({ data: { key, value } }) => {
  await extStorage.setItem(key, value);
});

/**
 * content-script 引导唯一的站点判断：当前 URL 是不是已添加的站点，以及该站点是否允许注入。
 *
 * 以前这一步是让页面自己 `getExtStorage("metadata")` —— 整份 metadata store
 * （sites + solutions + snapshots + siteNameMap + siteHostMap + lastUserInfo）会被结构化克隆到
 * 每个标签页的页面上下文里，而实际只用到 `siteHostMap[host]` 一项；`allowExceptionSites` 的排除逻辑
 * 也随之搬到 SW 侧，页面只拿一个小对象。
 */
onMessage("matchSitePage", async ({ data: url }) => {
  const metadataStore = (await extStorage.getItem("metadata"))! ?? {};
  const siteId = metadataStore?.siteHostMap?.[getHostFromUrl(url)];
  if (!siteId) {
    return null;
  }

  const configStore = (await extStorage.getItem("config"))! ?? {};
  const allowContentScript = !(
    configStore?.contentScript?.allowExceptionSites === true &&
    metadataStore?.sites?.[siteId]?.allowContentScript === false
  );

  return { siteId, allowContentScript };
});

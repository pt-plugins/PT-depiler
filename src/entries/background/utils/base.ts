import { onMessage } from "@/messages.ts";
import { getExtStorage } from "./storage.ts";
import { stringifyQuery } from "@ptd/utils/url.ts";
import { getHostFromUrl } from "@ptd/site/utils/html.ts"; // 同 contextMenus：不能用 @ptd/site 主入口，会导致 sw 无法加载
import { matchSocialPageUrl } from "@ptd/social/pageUrlPatterns.ts"; // 仅引入构建期生成的轻量规则索引，避免把整个 social 包打进 SW
import type {
  IConfigPiniaStorageSchema,
  TContentScriptPosition,
  TContentScriptPositionStorageSchema,
} from "@/shared/types.ts";
import { DEFAULT_CONTENT_SCRIPT_INIT_POSITION } from "@/shared/utils/contentScriptPosition.ts";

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

  const configStore = ((await getExtStorage("config")) ?? {}) as Partial<IConfigPiniaStorageSchema>;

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

/**
 * content-script 引导唯一的页面判定：一次消息同时决定「页面类型」与「是否注入」。
 *
 * 以前是 matchSocialPage / matchSitePage 两条消息，引导要串行问两次；两者的判断其实同源
 * （都只看 `window.location.href`），合并后由这里统一裁决，引导只剩一次往返。
 *
 * 判断全部在扩展侧完成，页面上下文只拿一个极小的结果对象：不再把整份 metadata store
 * （sites + solutions + snapshots + siteNameMap + siteHostMap + lastUserInfo）结构化克隆到每个标签页，
 * `allowExceptionSites` 的排除逻辑也留在这里。
 */
onMessage("matchContentScriptPage", async ({ data: url }) => {
  const configStore = (await getExtStorage("config"))! ?? {};

  if (!(configStore?.contentScript?.enabled ?? true)) {
    return null;
  }

  const initPosition = configStore?.contentScript?.initPosition ?? DEFAULT_CONTENT_SCRIPT_INIT_POSITION;
  const contentScriptPositions: TContentScriptPositionStorageSchema =
    (await getExtStorage("contentScriptPosition")) ?? {};
  const getPosition = (siteKey: string): TContentScriptPosition => {
    const position = contentScriptPositions[siteKey];
    if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      return position;
    }
    return initPosition;
  };

  // 1. 社交站点优先：命中即按社交页面挂载；用户单独关掉的社交站点不挂载，也不再回落到站点匹配
  if (configStore?.contentScript?.enabledAtSocialSite ?? true) {
    const socialSite = matchSocialPageUrl(url);
    if (socialSite) {
      // 这里读到的是未经 store 默认值合并的原始存储，旧配置没有该字段，需要兜底为空数组
      if ((configStore?.contentScript?.disabledSocialSites ?? []).includes(socialSite)) {
        return null;
      }

      return { type: "social", socialSite, position: getPosition(socialSite) } as const;
    }
  }

  // 2. 已添加的站点：只需 host → siteId 一项判断
  const metadataStore = (await getExtStorage("metadata"))! ?? {};
  const siteId = metadataStore?.siteHostMap?.[getHostFromUrl(url)];
  if (!siteId) {
    return null;
  }

  const allowContentScript = !(
    configStore?.contentScript?.allowExceptionSites === true &&
    metadataStore?.sites?.[siteId]?.allowContentScript === false
  );

  return allowContentScript ? ({ type: "site", siteId, position: getPosition(siteId) } as const) : null;
});

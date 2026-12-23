<script setup lang="ts">
import { provide, useTemplateRef, ref, shallowReactive, computed, withModifiers, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { useDraggable, useEventListener } from "@vueuse/core";
import { type ITorrent } from "@ptd/site";

import { sendMessage } from "@/messages.ts";
import { useConfigStore } from "@/options/stores/config.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import type { TContentScriptAnchor } from "@/shared/types.ts";
import {
  DEFAULT_CONTENT_SCRIPT_INIT_POSITION,
  isContentScriptPositionInViewport,
  resolveContentScriptAnchor,
} from "@/shared/utils/contentScriptPosition.ts";

import { REMOTE_DOWNLOAD_DIALOG_DATA_KEY, usePtdData } from "./injectionKeys.ts";
import type { IRemoteDownloadDialogData } from "./types.ts";
import { currentView, pageType, updatePageType } from "./page.ts";

import SpeedDialBtn from "./components/SpeedDialBtn.vue";
import SentToDownloaderDialog from "@/options/components/SentToDownloaderDialog/Index.vue";

const configStore = useConfigStore();
const runtimeStore = useRuntimeStore();
const { t } = useI18n();

const ptdIcon = chrome.runtime.getURL("icons/logo/64.png");
const ptdData = usePtdData();

const el = useTemplateRef<HTMLElement>("el");
provide("app", el);

const openSpeedDial = ref<boolean>(false);
const { x, y, style } = useDraggable(el, {
  preventDefault: true,
  initialValue: { x: -100, y: -100 }, // Default position off-screen
  onEnd: ({ x, y }) => {
    const position = { x, y };
    // 同步更新页面上下文数据：contentRoot 被站点移除后会用同一个 data 重新挂载
    ptdData.position = position;
    const siteKey = ptdData.siteId ?? ptdData.socialSite;
    if (siteKey) {
      // 不立即落盘（immediate=false），交给 SW 的 patchExtStorage 按攒批窗口写回
      sendMessage("patchExtStorage", {
        ops: [{ storage: "contentScriptPosition", path: [siteKey], value: position }],
      }).catch(() => {});
    }
  },
});

function getViewportSize() {
  const { clientWidth, clientHeight } = document.documentElement;
  return { width: clientWidth, height: clientHeight };
}

function getElementSize() {
  const rect = el.value?.getBoundingClientRect();
  return { width: rect?.width || 64, height: rect?.height || 64 };
}

function getInitPosition(): TContentScriptAnchor {
  return configStore.contentScript?.initPosition ?? DEFAULT_CONTENT_SCRIPT_INIT_POSITION;
}

/** 按 initPosition 重置按钮位置（不写回动态位置存储） */
function resetToInitPosition(anchor: TContentScriptAnchor = getInitPosition()) {
  const position = resolveContentScriptAnchor(anchor, getViewportSize(), getElementSize());
  x.value = position.x;
  y.value = position.y;
  ptdData.position = anchor; // 重挂载后沿用重置后的初始位置
}

function applyInitialPosition() {
  const viewport = getViewportSize();
  const element = getElementSize();
  const storedPosition = ptdData.position;

  if (
    storedPosition &&
    typeof storedPosition === "object" &&
    isContentScriptPositionInViewport(storedPosition, viewport, element)
  ) {
    x.value = storedPosition.x;
    y.value = storedPosition.y;
    return;
  }

  const anchor = typeof storedPosition === "string" ? storedPosition : getInitPosition();
  resetToInitPosition(anchor);
}

// 视窗大小变化：仅当当前坐标超出视窗范围时，按 initPosition 重置位置
useEventListener(window, "resize", () => {
  const position = { x: x.value, y: y.value };
  if (!isContentScriptPositionInViewport(position, getViewportSize(), getElementSize())) {
    resetToInitPosition();
  }
});

// configStore 异步恢复完成后，初始化展开状态与按钮位置
onMounted(async () => {
  await configStore.$onReady();
  openSpeedDial.value = configStore.contentScript?.defaultOpenSpeedDial ?? false;

  if (openSpeedDial.value) {
    updatePageType(ptdData).catch(() => {});
  }

  // 等一帧让 shadow DOM 里的样式表生效，初始位置定位依赖按钮的实际宽高
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  applyInitialPosition();
});

const remoteDownloadDialogData = shallowReactive<IRemoteDownloadDialogData>({
  show: false,
  torrents: [] as ITorrent[],
  isDefaultSend: false,
});
provide(REMOTE_DOWNLOAD_DIALOG_DATA_KEY, remoteDownloadDialogData);

const CUSTOM_DRAG_MIME = "text/json+ptd";

const isDragging = ref<boolean>(false);

function fixDraggingLink(link: string): string {
  if (!link.startsWith("http") && !link.startsWith("magnet:")) {
    return new URL(link, window.location.href).href; // 相对链接转换为绝对链接
  }
  return link;
}

document.addEventListener("dragstart", (e: DragEvent) => {
  const target = e.target as HTMLElement;
  if (target.tagName == "A") {
    const a = target as HTMLAnchorElement;
    const link = fixDraggingLink(a.href);
    if (link) {
      let list: ITorrent[] = [
        {
          site: ptdData.siteId || "",
          link,
          title: a.getAttribute("title") || target.innerText,
          id: getIDFromURL(URL.parse(link, location.href)),
        },
      ];
      e.dataTransfer?.setData(CUSTOM_DRAG_MIME, JSON.stringify(list));
    }
  }
  // fallback to default text/html behavior
});

const SIMPLE_URL_REGEX = /https?:\/\/[^\s]+/g;

function extractLinksManually(dataTransfer: DataTransfer): string[] {
  // prefer types: uri-list > html > text
  // ref: [MDN - Recommended_drag_types](https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API/Recommended_drag_types#dragging_links)
  if (Array.from(dataTransfer.types).includes("text/uri-list")) {
    const uriList = dataTransfer.getData("text/uri-list");
    if (uriList) {
      return uriList
        .split("\r\n")
        .map((line) => line.trim())
        .filter((uri) => !uri.startsWith("#") && uri.startsWith("http"));
    }
  }
  /**
   * 可以很好的适配<p><a href="...">...</a></p>这种情况
   * TODO: 但是面对选了一大片html的时候，可能会解析出来很多不是下载的链接，是否需要给每个站点/框架定义下载链接的正则表达式？
   * 比如简单的过滤 nexusphp => /passkey=[a-zA-Z0-9-]+/
   */
  if (dataTransfer.types.includes("text/html")) {
    const textData = dataTransfer.getData("text/html");
    if (textData) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(textData, "text/html");
      const links = Array.from(doc.querySelectorAll("a[href]")).map((a) => (a as HTMLAnchorElement).href);
      return links.filter((link) => link.startsWith("http") || link.startsWith("magnet:"));
    }
  }
  // fallback to plain text extraction
  if (dataTransfer.types.includes("text/plain")) {
    const textData = dataTransfer.getData("text/plain");
    if (textData) {
      return Array.from(
        textData
          .matchAll(SIMPLE_URL_REGEX)
          .map((matched) => matched[0])
          .filter((url) => URL.canParse(url)),
      );
    }
  }
  return [];
}

function getIDFromURL(url?: URL | null): string {
  if (!url) return "";
  // 尝试从 searchParams 中提取 id
  for (const i of ["id", "tid", "torrent_id", "torrentId", "hash", "hash_id"]) {
    if (url.searchParams.has(i)) {
      return url.searchParams.get(i) || "";
    }
  }
  // 如果无法从 searchParams 中解出 id，则尝试从 pathname 中提取 id
  if (url.pathname) {
    for (const pathnameMatcher of [/\/(\d+)(?:\/|$)/]) {
      const match = url.pathname.match(pathnameMatcher);
      if (match) {
        return match[1] || "";
      }
    }
  }
  return "";
}

function onDrop(event: DragEvent) {
  const dataTransfer = event.dataTransfer;
  if (!dataTransfer) {
    isDragging.value = false;
    return;
  }
  let torrents: ITorrent[] = [];
  // perfer types: custom > manual
  if (Array.from(dataTransfer.types).includes(CUSTOM_DRAG_MIME)) {
    try {
      torrents = JSON.parse(dataTransfer.getData(CUSTOM_DRAG_MIME));
    } catch (error) {
      console.warn("[PTD] Failed to parse dropped data as JSON:", error);
    }
  } else {
    // 尝试从其他类型中提取链接
    const links = extractLinksManually(dataTransfer);
    for (const link of links) {
      const url = URL.parse(link);
      if (!url || !(url.protocol.startsWith("http") || url.protocol.startsWith("magnet"))) continue;
      const torrentData: ITorrent = { link, title: "", site: ptdData.siteId || "", id: getIDFromURL(url) };
      torrents.push(torrentData);
    }
  }
  if (torrents.length > 0) {
    console.debug("[PTD] Dropped data:", torrents);
    remoteDownloadDialogData.torrents = torrents;
    remoteDownloadDialogData.show = true;
  } else {
    console.warn("[PTD] No valid torrent data found in the dropped content.");
  }
  isDragging.value = false; // 重置拖拽状态
}

const dropAction = computed(() => {
  if (ptdData.siteId && (configStore.contentScript?.dragLinkOnSpeedDial ?? true)) {
    return {
      drop: withModifiers((e) => onDrop(e as DragEvent), ["prevent"]),
      dragover: withModifiers(() => (isDragging.value = true), ["prevent"]),
      dragenter: () => withModifiers(() => (isDragging.value = true), ["prevent"]),
      // dragleave 和 mouseleave 事件直接使用 vue 的普通注册方式，而不是用 对象方式（因为不会有任何副作用）
    };
  }
  return {};
});

function openOptions() {
  sendMessage("openOptionsPage", "/");
}
</script>

<template>
  <v-theme-provider :theme="configStore.contentScript.applyTheme ? configStore.uiTheme : ''">
    <div
      ref="el"
      :style="style"
      style="position: fixed"
      :class="{
        'ptd-fade-enter': configStore.contentScript.fadeEnterStyle,
      }"
    >
      <v-speed-dial
        v-model="openSpeedDial"
        :close-on-content-click="false"
        disable-initial-focus
        no-click-animation
        persistent
      >
        <template v-slot:activator="{ props: activatorProps }">
          <v-fab
            v-bind="activatorProps"
            color="amber"
            icon
            size="x-large"
            @click="updatePageType(ptdData)"
            @mouseleave.prevent="isDragging = false"
            @dragleave.prevent="isDragging = false"
            v-on="dropAction"
          >
            <v-avatar :class="{ 'ptd-fab-loading': isDragging }" :image="ptdIcon" color="transparent" rounded="0" />
          </v-fab>
        </template>

        <!-- 这里根据 pageType 来决定显示哪些按钮 -->
        <component :is="currentView" :key="pageType" />

        <SpeedDialBtn
          key="home"
          color="amber"
          icon="mdi-home"
          :title="t('contentScript.openPTD')"
          @click="openOptions"
        />
      </v-speed-dial>
    </div>

    <v-snackbar-queue v-model="runtimeStore.uiGlobalSnackbar" closable :attach="true" />

    <SentToDownloaderDialog
      v-model="remoteDownloadDialogData.show"
      :content-class="['bg-white']"
      :torrent-items="remoteDownloadDialogData.torrents"
      :is-default-send="remoteDownloadDialogData.isDefaultSend"
    />
  </v-theme-provider>
</template>

<style scoped lang="scss">
@keyframes onFABLoading {
  100% {
    transform: rotate(360deg);
  }
}

.ptd-fab-loading {
  animation: onFABLoading 1.9s linear infinite running;
}
</style>

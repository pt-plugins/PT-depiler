import { onUnmounted, watch } from "vue";
import { useI18n } from "vue-i18n";

import { useRuntimeStore } from "@/options/stores/runtime.ts";

import { pageType } from "../page.ts";
import { siteInstance } from "../utils.ts";
import type { IAdvanceListDialogData } from "../types.ts";

const BAR_ATTR = "data-ptd-advance-list-bar";

/**
 * 监听页面中可动态展开的种子列表区块（如 NexusPHP userdetails.php 的发布/做种/下载/完成/未完成列表），
 * 当区块展开并加载出种子表格时，在表格上方注入隔离样式的「高级列表」快捷按钮，点击即可针对该区块打开高级列表弹窗。
 */
export function useExpandableListSections(advanceListDialogData: IAdvanceListDialogData) {
  const { t } = useI18n();
  const runtimeStore = useRuntimeStore();

  const ptdIcon = chrome.runtime.getURL("icons/logo/64.png");

  let observer: MutationObserver | null = null;
  let rafId: number | null = null;

  function removeInjectedBars() {
    document.querySelectorAll(`[${BAR_ATTR}]`).forEach((el) => el.remove());
  }

  function createInlineBar(section: {
    key: string;
    label: string;
    container: HTMLElement;
    count: number;
  }): HTMLElement {
    const host = document.createElement("div");
    host.setAttribute(BAR_ATTR, "1");
    host.dataset.ptdSectionKey = section.key;
    host.dataset.ptdCount = String(section.count);
    host.style.cssText = "display: flex; align-items: center; justify-content: flex-start; margin: 6px 0;";

    const shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        display: inline-flex;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border: none;
        border-radius: 4px;
        background: #3f51b5;
        color: #ffffff;
        font-size: 12px;
        font-weight: 500;
        line-height: 1.4;
        cursor: pointer;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
        transition: background-color 0.15s ease, opacity 0.15s ease, box-shadow 0.15s ease;
      }
      button:hover:not(:disabled) {
        background: #303f9f;
        box-shadow: 0 2px 5px rgba(0, 0, 0, 0.26);
      }
      button:active:not(:disabled) {
        background: #283593;
      }
      button:disabled {
        opacity: 0.65;
        cursor: wait;
      }
      img {
        width: 14px;
        height: 14px;
        display: block;
        flex-shrink: 0;
      }
    `;

    const button = document.createElement("button");
    button.type = "button";
    button.title = `${section.label} - ${t("contentScript.advanceList")}`;

    const icon = document.createElement("img");
    icon.src = ptdIcon;
    icon.alt = "PTD";

    const labelSpan = document.createElement("span");
    labelSpan.textContent = `${t("contentScript.advanceList")} (${section.count})`;

    button.append(icon, labelSpan);

    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      const site = siteInstance.value;
      if (!site || button.disabled) return;

      button.disabled = true;
      try {
        // 克隆区块 DOM 再解析，避免污染原页面节点
        const clonedContainer = section.container.cloneNode(true) as HTMLElement;
        const torrents = await site.transformListSection(
          { key: section.key, label: section.label, container: clonedContainer },
          location.href,
        );

        if (torrents.length === 0) {
          runtimeStore.showSnackbar(t("contentScript.noTorrentParsed"), { color: "error" });
          return;
        }

        runtimeStore.search.searchPlanKey = "all";
        runtimeStore.search.searchKey = "";

        advanceListDialogData.torrents = torrents;
        advanceListDialogData.sections = [{ key: section.key, label: section.label, torrents }];
        advanceListDialogData.show = true;
      } catch (e) {
        console.error("[PTD] Failed to parse expandable list section:", e);
        runtimeStore.showSnackbar(t("contentScript.parsePageFailed"), { color: "error" });
      } finally {
        button.disabled = false;
      }
    });

    shadow.append(style, button);
    return host;
  }

  function syncInlineBars() {
    const site = siteInstance.value;
    if (!site || pageType.value !== "list") {
      removeInjectedBars();
      return;
    }

    const expandedSections = site.getExpandableListSections(document);
    const activeContainers = new Set(expandedSections.map((s) => s.container));

    // 清理已收起或已无有效表格的旧按钮
    document.querySelectorAll<HTMLElement>(`[${BAR_ATTR}]`).forEach((bar) => {
      const stillActive = Array.from(activeContainers).some((container) => container.contains(bar));
      if (!stillActive) {
        bar.remove();
      }
    });

    for (const section of expandedSections) {
      const existingBar = section.container.querySelector<HTMLElement>(`[${BAR_ATTR}]`);
      if (
        existingBar &&
        existingBar.dataset.ptdSectionKey === section.key &&
        existingBar.dataset.ptdCount === String(section.count) &&
        existingBar.nextElementSibling === section.table
      ) {
        continue;
      }

      existingBar?.remove();

      const parent = section.table.parentElement;
      if (!parent) continue;

      const bar = createInlineBar(section);
      parent.insertBefore(bar, section.table);
    }
  }

  function scheduleSync() {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      syncInlineBars();
    });
  }

  function isOwnMutation(records: MutationRecord[]): boolean {
    return records.every((record) => {
      if (record.type === "childList") {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        return nodes.length > 0 && nodes.every((node) => node instanceof HTMLElement && node.hasAttribute(BAR_ATTR));
      }
      return record.target instanceof HTMLElement && record.target.hasAttribute(BAR_ATTR);
    });
  }

  function stopObserving() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    observer?.disconnect();
    observer = null;
    removeInjectedBars();
  }

  function startObserving() {
    stopObserving();

    if (!siteInstance.value || pageType.value !== "list") {
      return;
    }

    // 仅在包含可展开列表特征的页面（如 userdetails.php）启动观察，避免在普通 torrents.php 增加额外 DOM 观察开销
    const hasExpandableListContext =
      /\/userdetails\.php\b/i.test(location.href) || siteInstance.value.getExpandableListSections(document).length > 0;

    if (!hasExpandableListContext || !document.body) {
      return;
    }

    syncInlineBars();

    observer = new MutationObserver((records) => {
      if (isOwnMutation(records)) return;
      scheduleSync();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden"],
    });
  }

  watch(
    [siteInstance, pageType],
    () => {
      startObserving();
    },
    { immediate: true },
  );

  onUnmounted(() => {
    stopObserving();
  });
}

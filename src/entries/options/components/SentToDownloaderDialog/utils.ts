import type { ITorrent } from "@ptd/site";
import type { IDownloadTorrentResult } from "@/shared/types.ts";
import type { TDownloaderKey } from "@/shared/types/storages/metadata.ts";
import type { CAddTorrentOptions } from "@ptd/downloader";
import { datePathTemplateVars, expandPathTemplate } from "@ptd/downloader/utils/pathTemplate.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";
import { sendMessage } from "@/messages.ts";

export async function sendTorrentToDownloader(
  torrentItems: ITorrent[],
  downloaderId: TDownloaderKey,
  addTorrentOptions: CAddTorrentOptions,
): Promise<void> {
  const runtimeStore = useRuntimeStore();
  const metadataStore = useMetadataStore();

  // 预处理自定义输入
  for (const key of ["savePath", "label"] as (keyof typeof addTorrentOptions)[]) {
    if ((addTorrentOptions[key] as string).includes("<...>")) {
      // 此处允许空字符 ""， 但不允许用户取消（即取消动态替换操作则认为取消推送任务）
      const userInput = prompt(`请输入替换 ${key} 中的 <...> 的内容：`);
      if (userInput !== null) {
        // @ts-ignore
        addTorrentOptions[key] = (addTorrentOptions[key] as string).replace("<...>", userInput.trim());
      } else {
        return Promise.reject(`因取消输入 ${key} 中的 <...> 的内容而停止推送`); // 用户取消输入，则跳过该任务
      }
    }
  }

  // 预构造动态替换映射表
  const nowDate = new Date();
  const baseReplaceMap: Record<string, string> = {
    ...datePathTemplateVars(nowDate),
  };

  // 搜索相关动态替换
  if (runtimeStore.search.searchKey !== "") {
    baseReplaceMap["search:keyword"] = runtimeStore.search.searchKey;
  }

  if (runtimeStore.search.searchPlanKey !== "") {
    baseReplaceMap["search:plan"] = metadataStore.getSearchSolutionName(runtimeStore.search.searchPlanKey);
  }

  const tasks: Array<{ title: string; promise: Promise<IDownloadTorrentResult> }> = [];

  for (const torrent of torrentItems) {
    const realAddTorrentOptions: Partial<CAddTorrentOptions> = { ...addTorrentOptions };

    const replaceMap: Record<string, string> = {
      "torrent.title": torrent.title ?? "",
      "torrent.subTitle": torrent.subTitle ?? "",
      "torrent.category": (torrent.category as string) ?? "",
      ...baseReplaceMap,
    };

    if (torrent.site) {
      replaceMap["torrent.site"] = torrent.site;
      replaceMap["torrent.siteName"] = await metadataStore.getSiteName(torrent.site);
    }

    for (const key of ["savePath", "label"] as const) {
      const value = realAddTorrentOptions[key];
      if (value === "") {
        // 空值表示「交给下载器自己决定」，而不是把空字符串当成路径/标签发过去
        delete realAddTorrentOptions[key];
      } else if (value) {
        realAddTorrentOptions[key] = expandPathTemplate(value, replaceMap) ?? value;
      }
    }

    tasks.push({
      title: torrent.title ?? "",
      promise: sendMessage("downloadTorrent", {
        torrent,
        downloaderId: downloaderId,
        addTorrentOptions: realAddTorrentOptions as CAddTorrentOptions,
      }),
    });
  }

  if (tasks.length === 0) {
    runtimeStore.showSnackbar("似乎并没有任务发送到下载器", { color: "warning" });
    return;
  }

  const settled = await Promise.allSettled(tasks.map((task) => task.promise));
  const failureMessages: string[] = [];
  const fulfilledResults: Array<{ title: string; result: IDownloadTorrentResult }> = [];

  settled.forEach((item, index) => {
    const title = tasks[index].title;
    if (item.status === "rejected") {
      const message = formatDownloadError(item.reason);
      failureMessages.push(message);
      runtimeStore.showSnackbar(`[${title}] 发送到下载器失败！错误信息： ${message}`, { color: "error" });
      return;
    }

    const result = item.value;
    if (!result || typeof result.downloadStatus !== "string") {
      const message = "下载器未返回有效的任务状态";
      failureMessages.push(message);
      runtimeStore.showSnackbar(`[${title}] 发送到下载器失败！错误信息： ${message}`, { color: "error" });
      return;
    }

    if (result.downloadStatus === "failed") {
      const message = result.errorMessage?.trim() || "下载器未返回具体错误原因";
      failureMessages.push(message);
      runtimeStore.showSnackbar(`[${title}] 发送到下载器失败！错误信息： ${message}`, { color: "error" });
    }
    fulfilledResults.push({ title, result });
  });

  const failedCount =
    fulfilledResults.filter(({ result }) => result.downloadStatus === "failed").length +
    (settled.length - fulfilledResults.length);
  const successCount =
    fulfilledResults.length - fulfilledResults.filter(({ result }) => result.downloadStatus === "failed").length;
  const pendingCount = fulfilledResults.filter(({ result }) => result.downloadStatus === "pending").length;
  const color = failedCount > 0 ? (successCount > 0 ? "warning" : "error") : "success";
  const firstFailureMessage = failureMessages[0];

  runtimeStore.showSnackbar(
    `成功发送 ${successCount} 个任务到下载器` +
      (pendingCount > 0 ? `（${pendingCount} 在下载队列中）` : "") +
      (failedCount > 0 ? `，有 ${failedCount} 个任务发送失败` : "") +
      (firstFailureMessage ? `：${firstFailureMessage}` : ""),
    { color },
  );
}

function formatDownloadError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim() || (error.name && error.name !== "Error" ? error.name : "未知错误");
  }
  if (typeof error === "string") {
    return error.trim() || "未知错误";
  }
  try {
    const text = JSON.stringify(error);
    return text && text !== "{}" ? text : "未知错误";
  } catch {
    return String(error) || "未知错误";
  }
}

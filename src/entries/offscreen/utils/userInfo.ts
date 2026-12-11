import PQueue from "p-queue";
import { format } from "date-fns";
import { isEmpty, unset } from "es-toolkit/compat";
import type { IUserInfo } from "@ptd/site";
import { EResultParseStatus } from "@ptd/site";

import { onMessage, sendMessage, USER_INFO_QUEUE_CANCELLED } from "@/messages.ts";
import type { IMetadataPiniaStorageSchema, IConfigPiniaStorageSchema, TUserInfoStorageSchema } from "@/shared/types.ts";

import { logger } from "./logger.ts";
import { getSiteInstance } from "./site.ts";

const flushQueue = new PQueue({ concurrency: 1 }); // 默认设置为 1，避免并发搜索
const setSiteLastUserInfoQueue = new PQueue({ concurrency: 1 }); // 专门用于 setSiteLastUserInfo 的队列

flushQueue.addEventListener("active", async () => {
  const configStoreRaw = (await sendMessage("getExtStorage", "config")) as IConfigPiniaStorageSchema;
  const queueConcurrency = configStoreRaw?.userInfo?.queueConcurrency ?? 1;

  if (flushQueue.concurrency != queueConcurrency) {
    flushQueue.concurrency = queueConcurrency;
    logger({
      msg: `The concurrency of the user information refresh queue has been updated to ${flushQueue.concurrency}`,
    });
  }
});

onMessage("cancelUserInfoQueue", () => {
  // p-queue 10 起 clear() 会以 AbortError 结束被移除的排队任务，由 getSiteUserInfoResult 归一化后抛给调用方
  flushQueue.clear();
});

/**
 * p-queue 10 起 `clear()`（用户取消刷新）会以 AbortError 结束被移除的排队任务。
 * AbortError 是 DOMException，跨 `sendMessage` 边界序列化后无法可靠识别，
 * 这里统一归一化成稳定的错误信息，调用方用 `isUserInfoQueueCancelledError()` 判定。
 */
function normalizeUserInfoQueueCancellation<T>(task: Promise<T>): Promise<T> {
  return task.catch((error: unknown) => {
    if ((error as Error | undefined)?.name === "AbortError") {
      throw new Error(USER_INFO_QUEUE_CANCELLED);
    }
    throw error;
  });
}

export async function getSiteUserInfoResult(siteId: string) {
  const task = flushQueue.add(async () => {
    logger({ msg: `getSiteUserInfoResult for ${siteId}` });

    // 获取站点实例和配置信息
    const site = await getSiteInstance<"private">(siteId);

    // 尝试延长cookies
    try {
      await sendMessage("checkAndExtendCookies", site.url);
    } catch (error) {
      // 静默处理错误，不影响用户信息获取流程
      logger({ msg: `Failed to extend cookies for site ${siteId}`, level: "debug" });
    }

    // 获取历史信息
    const metadataStoreRaw = (await sendMessage("getExtStorage", "metadata")) as IMetadataPiniaStorageSchema;
    const configStoreRaw = (await sendMessage("getExtStorage", "config")) as IConfigPiniaStorageSchema;
    const rawLastUserInfo = metadataStoreRaw?.lastUserInfo?.[siteId as string];
    let userInfo: Partial<IUserInfo> = rawLastUserInfo?.status === EResultParseStatus.success ? rawLastUserInfo : {};

    if (site.allowQueryUserInfo) {
      // 仅在真正发起查询时，按 alwaysPickLastUserInfo 决定是否传入上次成功数据供 pickLast 复用
      const lastUserInfo = (configStoreRaw.userInfo.alwaysPickLastUserInfo ?? true) ? userInfo : {};
      userInfo = await site.getUserInfoResult(lastUserInfo);
    } else if (site.metadata.type === "private" && !site.isOnline && isEmpty(userInfo)) {
      // 如果 private 站点不允许查询用户信息，则尝试从 userInfo 中获取最近一次的用户信息（回退），以避免 metadata.lastUserInfo 为 undefined 的情况
      const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
      const userInfoSite = userInfoStore?.[siteId] ?? {};

      let maxDate = null;
      for (const date in userInfoSite) {
        if (
          userInfoSite[date].status === EResultParseStatus.success && // 如果是 PTPP 导入，可能存在 status 为 unknownError 的情况
          (!maxDate || new Date(date) > new Date(maxDate))
        ) {
          maxDate = date;
        }
      }

      if (maxDate) {
        userInfo = userInfoSite[maxDate];
      }
    }

    if (isEmpty(userInfo)) {
      userInfo = {
        site: siteId,
        status: EResultParseStatus.passParse,
        updateAt: +new Date(),
      };
    } else if (!userInfo.site) {
      userInfo = { ...userInfo, site: siteId };
    }

    await setSiteLastUserInfo(userInfo as IUserInfo);
    return userInfo as IUserInfo;
  });

  return (await normalizeUserInfoQueueCancellation(task))!;
}

onMessage("getSiteUserInfoResult", async ({ data: siteId }) => await getSiteUserInfoResult(siteId));

export async function setSiteLastUserInfo(userData: IUserInfo) {
  return setSiteLastUserInfoQueue.add(async () => {
    logger({ msg: `setSiteLastUserInfo for ${userData.site}`, data: userData });
    const site = userData.site;

    // 存储用户信息到 metadata 中（ pinia/webExtPersistence 会自动同步该部分信息 ）
    const metadataStore = ((await sendMessage("getExtStorage", "metadata")) ?? {}) as IMetadataPiniaStorageSchema;
    (metadataStore as IMetadataPiniaStorageSchema).lastUserInfo ??= {};
    (metadataStore as IMetadataPiniaStorageSchema).lastUserInfo[site] = userData;
    await sendMessage("setExtStorage", { key: "metadata", value: metadataStore });

    // 存储用户信息到 userInfo 中（仅当获取成功时）
    if (userData.status === EResultParseStatus.success) {
      const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
      userInfoStore[site] ??= {};
      const dateTime = format(userData.updateAt, "yyyy-MM-dd");
      userInfoStore[site][dateTime] = userData;
      await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore });
    }
  });
}

onMessage("setSiteLastUserInfo", async ({ data: userData }) => await setSiteLastUserInfo(userData));

onMessage("getSiteUserInfo", async ({ data: siteId }) => {
  const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
  return userInfoStore?.[siteId] ?? {};
});

onMessage("removeSiteUserInfo", async ({ data: { siteId, date } }) => {
  const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
  for (const day of date) {
    unset(userInfoStore, `${siteId}.${day}`);
  }
  await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore! });
});

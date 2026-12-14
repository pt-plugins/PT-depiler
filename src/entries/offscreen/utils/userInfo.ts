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

/**
 * 从 userInfo 历史存储中取某站点最近一次「成功」抓取的用户信息。
 * 该存储仅在成功时写入（PTPP 导入的除外，故仍按 status 过滤），天然是最近成功快照。
 */
async function getLastSuccessUserInfo(siteId: string): Promise<IUserInfo | undefined> {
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
  return maxDate ? userInfoSite[maxDate] : undefined;
}

/**
 * 抓取某站点的用户信息并落盘。
 *
 * `deferHistory` 给后台批量刷新用：只更新 `metadata.lastUserInfo`（小对象），
 * 历史记录留到本轮结束由 `setSiteUserInfoHistory` 一次写入，避免每站点整份读写 userInfo（#1819）。
 */
export async function getSiteUserInfoResult(siteId: string, deferHistory: boolean = false) {
  const task = flushQueue.add(async () => {
    logger({ msg: `getSiteUserInfoResult for ${siteId}` });

    // 获取站点实例和配置信息
    const site = await getSiteInstance<"private">(siteId);

    // 尝试延长cookies
    try {
      await sendMessage("checkAndExtendCookies", site.url);
    } catch {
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
      userInfo = (await getLastSuccessUserInfo(siteId)) ?? {};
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

    // 直接返回实际落盘结果：刷新失败保留旧值时，setSiteLastUserInfo 返回的是合并旧值后的最终数据
    return await setSiteLastUserInfo(userInfo as IUserInfo, deferHistory);
  });

  return (await normalizeUserInfoQueueCancellation(task))!;
}

onMessage("getSiteUserInfoResult", async ({ data }) => {
  const siteId = typeof data === "string" ? data : data.siteId;
  const deferHistory = typeof data === "string" ? false : (data.deferHistory ?? false);
  return await getSiteUserInfoResult(siteId, deferHistory);
});

/** 真正的失败状态：仅这些状态在开启 keepLastUserInfoOnFailure 时保留旧值；waiting/working/noResults/passParse 不触发。 */
const FAILURE_STATUS_TO_KEEP_LAST_USER_INFO = new Set<EResultParseStatus>([
  EResultParseStatus.unknownError,
  EResultParseStatus.parseError,
  EResultParseStatus.CFBlocked,
  EResultParseStatus.needLogin,
  EResultParseStatus.noUserInput,
]);

export async function setSiteLastUserInfo(userData: IUserInfo, deferHistory: boolean = false): Promise<IUserInfo> {
  return (await setSiteLastUserInfoQueue.add(async () => {
    logger({ msg: `setSiteLastUserInfo for ${userData.site}`, data: userData });
    const site = userData.site;

    /**
     * 刷新真正失败（CF 拦截、需要登录、解析错误等）时，以 userInfo 历史存储里最近一次成功记录为基准浅拷贝，
     * 仅覆盖本次的核心状态字段（site/status/updateAt），避免临时性错误导致 MyData 表格数值消失。
     * waiting/working/noResults/passParse 等非失败状态不触发；历史存储（userInfo）仍只在成功时写入，不受影响。
     * 与既有流程有差异，需在设置中显式开启（默认关闭）。原始存储未经默认值合并，旧配置需兜底为 false。
     * refs: https://github.com/pt-plugins/PT-depiler/issues/769
     */
    if (FAILURE_STATUS_TO_KEEP_LAST_USER_INFO.has(userData.status)) {
      const configStoreRaw = ((await sendMessage("getExtStorage", "config")) ?? {}) as IConfigPiniaStorageSchema;
      if (configStoreRaw.userInfo?.keepLastUserInfoOnFailure === true) {
        const lastSuccess = await getLastSuccessUserInfo(site);
        if (lastSuccess) {
          userData = { ...lastSuccess, site: userData.site, status: userData.status, updateAt: userData.updateAt };
        }
      }
    }

    // 存储用户信息到 metadata 中（ pinia/webExtPersistence 会自动同步该部分信息 ）
    // 读取放在失败回退之后：config 与历史记录的 await 均完成后再进入 metadata RMW 窗口，缩短并发覆盖窗口
    const metadataStore = ((await sendMessage("getExtStorage", "metadata")) ?? {}) as IMetadataPiniaStorageSchema;

    (metadataStore as IMetadataPiniaStorageSchema).lastUserInfo ??= {};
    (metadataStore as IMetadataPiniaStorageSchema).lastUserInfo[site] = userData;
    await sendMessage("setExtStorage", { key: "metadata", value: metadataStore });

    // 存储用户信息到 userInfo 中（仅当获取成功时）
    // deferHistory：批量刷新时不在每个站点上整份读写，交给本轮结束的 setSiteUserInfoHistory
    if (!deferHistory && userData.status === EResultParseStatus.success) {
      const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
      userInfoStore[site] ??= {};
      const dateTime = format(userData.updateAt, "yyyy-MM-dd");
      userInfoStore[site][dateTime] = userData;
      await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore });
    }

    // 返回最终落盘的数据（含刷新失败保留旧值时的浅拷贝合并结果）
    return userData;
  }))!;
}

/**
 * 批量写入本轮成功抓取的用户信息历史。
 *
 * 单个站点一次全量「读—改—写」的代价与整份 userInfo 体积成正比（实测 13.9 MB 时
 * 一次 set ≈ 3.4 s、一次 get ≈ 0.6 s），70 个站点串行就是 200 秒级别的刷新（#1819）。
 * 合并成一次写入后，一轮的代价从 O(站点数 × 历史体积) 降回 O(历史体积)。
 */
export async function setSiteUserInfoHistory(entries: IUserInfo[]): Promise<void> {
  if (entries.length === 0) {
    return;
  }

  return (await setSiteLastUserInfoQueue.add(async () => {
    const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
    let written = 0;

    for (const userData of entries) {
      if (userData.status !== EResultParseStatus.success) {
        continue; // 历史库只记录成功结果，与原逐站点流程保持一致
      }
      userInfoStore[userData.site] ??= {};
      userInfoStore[userData.site][format(userData.updateAt, "yyyy-MM-dd")] = userData;
      written += 1;
    }

    if (written === 0) {
      return;
    }

    logger({ msg: `setSiteUserInfoHistory for ${written} sites` });
    await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore });
  }))!;
}

onMessage("setSiteUserInfoHistory", async ({ data: entries }) => {
  await setSiteUserInfoHistory(entries);
});

// 消息协议声明为 void：这里显式丢弃 setSiteLastUserInfo 的返回值，不改变消息协议签名
onMessage("setSiteLastUserInfo", async ({ data: userData }) => {
  await setSiteLastUserInfo(userData);
});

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

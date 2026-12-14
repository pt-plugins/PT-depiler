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
 * 抓取某站点的用户信息。只负责抓取，落盘交给调用方的 `setSiteLastUserInfo`。
 */
async function fetchSiteUserInfo(siteId: string): Promise<IUserInfo> {
  const task = flushQueue.add(async () => {
    logger({ msg: `fetchSiteUserInfo for ${siteId}` });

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

    return userInfo as IUserInfo;
  });

  return (await normalizeUserInfoQueueCancellation(task))!;
}

onMessage("getSiteUserInfoResult", async ({ data }) => {
  // 老的消息形态是裸 siteId（选项页、外接 bridge 都这么传），新形态才是对象
  const { siteId, defer = false } = typeof data === "string" ? { siteId: data } : data;
  const userInfo = await fetchSiteUserInfo(siteId);
  return await setSiteLastUserInfo(userInfo, defer);
});

/** 真正的失败状态：仅这些状态在开启 keepLastUserInfoOnFailure 时保留旧值；waiting/working/noResults/passParse 不触发。 */
const FAILURE_STATUS_TO_KEEP_LAST_USER_INFO = new Set<EResultParseStatus>([
  EResultParseStatus.unknownError,
  EResultParseStatus.parseError,
  EResultParseStatus.CFBlocked,
  EResultParseStatus.needLogin,
  EResultParseStatus.noUserInput,
]);

/**
 * 待落盘的结果：按站点去重，保留该站点最近一次尝试（失败也保留，`metadata.lastUserInfo` 需要它）。
 *
 * offscreen 基本常驻，所以先在内存里攒批再提交：单次提交要把整份 userInfo 读出来再写回去，
 * 代价与历史体积成正比（实测 13.9 MB 时一次 set 约 3.4 s、一次 get 约 0.6 s），
 * 逐站点提交就是 70 次这样的读写，即 #1819 里一轮 200 秒的来源。
 */
const pendingUserInfoResult = new Map<string, IUserInfo>();

/** 攒批窗口：每隔 5 秒或攒够 8 条以上就提交一次，尽量少丢已被强杀打断的进度 */
const USER_INFO_FLUSH_INTERVAL_MS = 5_000;
const USER_INFO_FLUSH_THRESHOLD = 8;

let userInfoFlushTimer: ReturnType<typeof setTimeout> | undefined;

/** 整份 userInfo 的写链：攒批提交、单站立即写入、删除历史都排在这条链上，避免互相覆盖 */
let userInfoHistoryWriteChain: Promise<void> = Promise.resolve();

function runOnHistoryWriteChain(task: () => Promise<void>): Promise<void> {
  const run = userInfoHistoryWriteChain.then(task);
  userInfoHistoryWriteChain = run.catch(() => {});
  return run;
}

function scheduleUserInfoFlush(delay: number = USER_INFO_FLUSH_INTERVAL_MS) {
  if (userInfoFlushTimer !== undefined || pendingUserInfoResult.size === 0) {
    return;
  }
  userInfoFlushTimer = setTimeout(() => {
    userInfoFlushTimer = undefined;
    void commitPendingUserInfoResult();
  }, delay);
}

/** 把缓冲区里的结果落盘 */
async function commitPendingUserInfoResult(): Promise<void> {
  if (userInfoFlushTimer !== undefined) {
    clearTimeout(userInfoFlushTimer);
    userInfoFlushTimer = undefined;
  }
  if (pendingUserInfoResult.size === 0) {
    return;
  }

  // 先把当前批次摘出来：提交期间新到的结果留在缓冲区，等下一次提交
  const batch = [...pendingUserInfoResult.values()];
  pendingUserInfoResult.clear();

  logger({ msg: `commit user info for ${batch.length} sites` });
  await writeUserInfoResults(batch);
}

/**
 * 写历史：只记录成功结果，整份 userInfo 一次读改写。
 *
 * 所有历史写入都排在同一条链上，避免「读整份、改、写回整份」互相覆盖。
 */
async function writeUserInfoHistory(entries: IUserInfo[]): Promise<void> {
  const successes = entries.filter((entry) => entry.status === EResultParseStatus.success);
  if (successes.length === 0) {
    return;
  }

  await runOnHistoryWriteChain(async () => {
    const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
    for (const userData of successes) {
      userInfoStore[userData.site] ??= {};
      userInfoStore[userData.site][format(userData.updateAt, "yyyy-MM-dd")] = userData;
    }
    await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore });
  });
}

/** 写 `metadata.lastUserInfo`：所有站点最近一次尝试（含失败），小对象、单次写入 */
async function writeLastUserInfo(entries: IUserInfo[]): Promise<void> {
  if (entries.length === 0) {
    return;
  }

  await setSiteLastUserInfoQueue.add(async () => {
    const metadataStore = ((await sendMessage("getExtStorage", "metadata")) ?? {}) as IMetadataPiniaStorageSchema;
    (metadataStore as IMetadataPiniaStorageSchema).lastUserInfo ??= {};
    for (const userData of entries) {
      (metadataStore as IMetadataPiniaStorageSchema).lastUserInfo[userData.site] = userData;
    }
    await sendMessage("setExtStorage", { key: "metadata", value: metadataStore });
  });
}

/**
 * 落盘一批结果：先历史，后 `metadata.lastUserInfo`。
 *
 * 顺序是刻意的：中途被杀时最坏是「历史有、metadata 没有」，下一轮会重新抓一遍补上；
 * 反过来则会出现「metadata 说今天已刷新、历史却没有」，且当天不会再补。
 */
async function writeUserInfoResults(entries: IUserInfo[]): Promise<void> {
  await writeUserInfoHistory(entries);
  await writeLastUserInfo(entries);
}

/**
 * 落盘一次抓取结果。
 *
 * - `defer`：进缓冲区，攒够 8 条或等满 5 秒再统一提交（后台批量刷新用）；
 * - 否则立即写入，先历史、后 metadata（单站手动刷新用，调用方随后要看结果）。
 */
async function setSiteLastUserInfo(userData: IUserInfo, defer: boolean = false): Promise<IUserInfo> {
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
      const lastSuccess = await getLastSuccessUserInfo(userData.site);
      if (lastSuccess) {
        userData = { ...lastSuccess, site: userData.site, status: userData.status, updateAt: userData.updateAt };
      }
    }
  }

  if (defer) {
    pendingUserInfoResult.set(userData.site, userData);
    if (pendingUserInfoResult.size > USER_INFO_FLUSH_THRESHOLD) {
      await commitPendingUserInfoResult();
    } else {
      scheduleUserInfoFlush();
    }
    return userData;
  }

  await writeUserInfoResults([userData]);
  return userData;
}

onMessage("getSiteUserInfo", async ({ data: siteId }) => {
  const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
  return userInfoStore?.[siteId] ?? {};
});

onMessage("removeSiteUserInfo", async ({ data: { siteId, date } }) => {
  // 先丢掉缓冲区里、即将被删除的那几天，避免稍后提交时又写回去
  const pending = pendingUserInfoResult.get(siteId);
  if (pending && date.includes(format(pending.updateAt, "yyyy-MM-dd"))) {
    pendingUserInfoResult.delete(siteId);
  }

  await runOnHistoryWriteChain(async () => {
    const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
    for (const day of date) {
      unset(userInfoStore, `${siteId}.${day}`);
    }
    await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore! });
  });
});

import PQueue from "p-queue";
import { format } from "date-fns";
import { isEmpty, unset } from "es-toolkit/compat";
import type { IUserInfo } from "@ptd/site";
import { EResultParseStatus } from "@ptd/site";

import { onMessage, sendMessage, USER_INFO_QUEUE_CANCELLED } from "@/messages.ts";
import type { TPatchExtStorageOp } from "@/background/utils/storage.ts";
import type { IMetadataPiniaStorageSchema, IConfigPiniaStorageSchema, TUserInfoStorageSchema } from "@/shared/types.ts";

import { logger } from "./logger.ts";
import { getSiteInstance } from "./site.ts";

const flushQueue = new PQueue({ concurrency: 1 }); // 默认设置为 1，避免并发搜索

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
 * 落盘一次抓取结果。
 *
 * 真正的写入在 SW 侧（它持有 userInfo 的内存副本并按 5 秒 / 8 条攒批）：
 * - `defer`：交给 SW 的写入队列攒批（后台批量刷新用）；
 * - 否则让 SW 立即提交（单站手动刷新用，调用方随后要看结果）。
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

  // 落盘在 SW 侧：它持有 extStorage 的内存副本，并按 5 秒 / 8 次攒批写回存储（#1819）
  const ops: TPatchExtStorageOp[] = [];
  if (userData.status === EResultParseStatus.success) {
    // 历史只记录成功结果
    ops.push({
      storage: "userInfo",
      path: [userData.site, format(userData.updateAt, "yyyy-MM-dd")],
      value: userData,
    });
  }
  // metadata.lastUserInfo 记录最近一次尝试（含失败）
  ops.push({ storage: "metadata", path: ["lastUserInfo", userData.site], value: userData });
  await sendMessage("patchExtStorage", { ops, immediate: !defer });
  return userData;
}

onMessage("getSiteUserInfo", async ({ data: siteId }) => {
  const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
  return userInfoStore?.[siteId] ?? {};
});

onMessage("removeSiteUserInfo", async ({ data: { siteId, date } }) => {
  // getExtStorage / setExtStorage 对 userInfo 走 SW 的内存缓存：读到的包含未落盘的结果，
  // 写回时 SW 会先 flush 队列再整份替换，删除的那几天不会被稍后的提交写回来。
  const userInfoStore = ((await sendMessage("getExtStorage", "userInfo")) ?? {}) as TUserInfoStorageSchema;
  for (const day of date) {
    unset(userInfoStore, `${siteId}.${day}`);
  }
  await sendMessage("setExtStorage", { key: "userInfo", value: userInfoStore });
});

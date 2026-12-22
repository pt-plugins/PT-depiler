import { set } from "es-toolkit/compat";
import { defineExtensionStorage } from "@webext-core/storage";

import { onMessage } from "@/messages.ts";
import {
  IConfigPiniaStorageSchema,
  IMetadataPiniaStorageSchema,
  TUserInfoStorageSchema,
  TSearchResultSnapshotStorageSchema,
  TKeepUploadTaskStorageSchema,
  TTorrentFavoriteStorageSchema,
  TContentScriptPositionStorageSchema,
} from "@/shared/types.ts";

export interface IExtensionStorageSchema {
  // 既可以被 pinia 使用，也可以被其他地方使用
  config: IConfigPiniaStorageSchema;

  metadata: IMetadataPiniaStorageSchema;

  userInfo: TUserInfoStorageSchema; // 用于存储用户信息
  searchResultSnapshot: TSearchResultSnapshotStorageSchema; // 用于存储搜索结果快照
  keepUploadTask: TKeepUploadTaskStorageSchema; // 用于存储辅种任务
  torrentFavorite: TTorrentFavoriteStorageSchema; // 用于存储种子收藏
  contentScriptPosition: TContentScriptPositionStorageSchema; // 用于存储 content-script 拖拽后的位置（不进备份）
}

export type TExtensionStorageKey = keyof IExtensionStorageSchema;

/**
 * 注意 extStore 不能在 offscreen 中使用，如果在 offscreen 中有需要，请使用 sw 提供的 sendMessage('getExtStorage' | 'setExtStorage')
 */
export const extStorage = defineExtensionStorage<IExtensionStorageSchema>(chrome.storage.local);

/** patchExtStorage 的一次修改：把 storage 对应的内存对象按 path 设成 value（path 为空表示整份替换） */
export interface TPatchExtStorageOp {
  storage: TExtensionStorageKey;
  path: (string | number)[];
  value: unknown;
}

/**
 * SW 侧的 extStorage 内存缓存 + 攒批写入队列（#1819）。
 *
 * `userInfo` 是一份所有站点共用的大对象（实测量级 14 MB），每次改一条就整份读写一次非常贵。
 * 这里把被 patch 过的 key 用 Map 缓存在 SW 内存里，写入方只需要发送一条很小的
 * `patchExtStorage`（路径 + 值），由 SW 改内存副本并按 5 秒 / 8 次攒批写回 storage；
 * 不再「sendMessage 取整份 → 改 → sendMessage 写整份」来回搬 14 MB。
 *
 * 只有被 patch 过的 key 才进缓存：其它 key（比如 40 MB 的快照）仍然直接读写存储，不占 SW 内存。
 *
 * 本模块的运行时导入方只有 background（offscreen / 选项页 只用 `import type`），
 * 所以下面这些 onMessage / chrome.storage.onChanged 的副作用只在 SW（Firefox 为后台页）里发生。
 */

/** key → 内存副本（只在 patchExtStorage 命中某个 key 时载入） */
const storageCache = new Map<TExtensionStorageKey, unknown>();

/** 本轮攒批中被改过的 key；Set 保持首次改动的顺序，flush 时按这个顺序写回 */
const dirtyKeys = new Set<TExtensionStorageKey>();

/** 攒批窗口：每隔 5 秒或攒够 8 次 patchExtStorage 提交一次，尽量少丢已被强杀打断的进度 */
const FLUSH_INTERVAL_MS = 5_000;
const FLUSH_THRESHOLD = 8;

let flushTimer: ReturnType<typeof setTimeout> | undefined;
let pendingPatchCount = 0;

/** 所有写回 storage 的操作串行在这条链上，避免互相覆盖 */
let writeChain: Promise<void> = Promise.resolve();

function runOnWriteChain(task: () => Promise<void>): Promise<void> {
  const run = writeChain.then(task);
  writeChain = run.catch(() => {});
  return run;
}

/** 自己写 storage 时临时摘掉 onChanged 监听：否则刚写进去的 key 会被当成外部修改而丢掉缓存 */
async function withoutStorageListener(task: () => Promise<void>): Promise<void> {
  chrome.storage.onChanged.removeListener(onStorageChanged);
  try {
    await task();
  } finally {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }
}

function scheduleFlush() {
  if (flushTimer !== undefined || dirtyKeys.size === 0) {
    return;
  }
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushExtStoragePatches();
  }, FLUSH_INTERVAL_MS);
}

/** 把被 patch 过的 key 按首次改动的顺序依次写回 storage */
export async function flushExtStoragePatches(): Promise<void> {
  if (flushTimer !== undefined) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  if (dirtyKeys.size === 0) {
    return;
  }

  const entries = [...dirtyKeys].map((key) => [key, storageCache.get(key)] as const);
  dirtyKeys.clear();
  pendingPatchCount = 0;

  await runOnWriteChain(async () => {
    await withoutStorageListener(async () => {
      for (const [key, value] of entries) {
        await extStorage.setItem(key, value as never);
      }
    });
  });
}

async function applyPatch(op: TPatchExtStorageOp) {
  if (op.path.length === 0) {
    // 空 path 表示整份替换
    storageCache.set(op.storage, op.value);
    dirtyKeys.add(op.storage);
    return;
  }

  let root: any = storageCache.has(op.storage) ? storageCache.get(op.storage) : await extStorage.getItem(op.storage);
  if (root === null || root === undefined || typeof root !== "object") {
    root = {};
  }
  // es-toolkit/compat 的 set 与 lodash 行为一致：沿 path 创建缺失的中间层，叶子整体替换
  set(root, op.path, op.value);
  storageCache.set(op.storage, root);
  dirtyKeys.add(op.storage);
}

/** 读 extStorage：已缓存的 key 返回内存副本（含尚未落盘的改动），其余直接读存储 */
export async function getExtStorage<T extends TExtensionStorageKey>(
  key: T,
): Promise<IExtensionStorageSchema[T] | null> {
  if (storageCache.has(key)) {
    return storageCache.get(key) as IExtensionStorageSchema[T];
  }
  return await extStorage.getItem(key);
}

/** 整份写 extStorage：如果该 key 有内存副本，先 flush 待写改动再覆盖缓存 */
export async function setExtStorage<T extends TExtensionStorageKey>(
  key: T,
  value: IExtensionStorageSchema[T],
): Promise<void> {
  if (storageCache.has(key)) {
    await flushExtStoragePatches();
    storageCache.set(key, value);
  }
  await withoutStorageListener(async () => {
    await extStorage.setItem(key, value);
  });
}

// @ts-ignore 协议声明返回非空；实际缺失时返回 null（与原先的 extStorage.getItem 行为一致）
onMessage("getExtStorage", async ({ data: key }) => {
  return await getExtStorage(key);
});

onMessage("setExtStorage", async ({ data: { key, value } }) => {
  await setExtStorage(key, value as never);
});

/** 把一组路径修改应用到内存副本，并按 5 秒 / 8 次攒批写回 storage；`immediate` 立即提交 */
export async function patchExtStorage(data: { ops: TPatchExtStorageOp[]; immediate?: boolean }): Promise<void> {
  for (const op of data.ops) {
    await applyPatch(op);
  }

  pendingPatchCount += 1;
  if (data.immediate || pendingPatchCount > FLUSH_THRESHOLD) {
    await flushExtStoragePatches();
  } else {
    scheduleFlush();
  }
}

/**
 * 把一组「路径 → 值」的修改交给 SW：它改 extStorage 的内存副本，并按 5 秒 / 8 次攒批写回存储。
 * `immediate` 立即提交（单站手动刷新 / 一轮刷新的收尾）。
 */
onMessage("patchExtStorage", async ({ data }) => {
  await patchExtStorage(data);
});

// 别的上下文（选项页的 pinia 持久化等）会直接写 chrome.storage.local：
// 只要缓存里的 key 变了就直接丢弃内存对象，下次用到时再从存储重新读
function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, areaName: string) {
  if (areaName !== "local") {
    return;
  }
  for (const key of Object.keys(changes)) {
    const k = key as TExtensionStorageKey;
    if (!storageCache.has(k)) {
      continue;
    }
    storageCache.delete(k);
    dirtyKeys.delete(k); // 连同尚未 flush 的改动一起丢弃
  }
}

chrome.storage.onChanged.addListener(onStorageChanged);

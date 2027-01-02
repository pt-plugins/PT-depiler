import { inject, type InjectionKey } from "vue";

import type { IAdvanceListDialogData, IFavoriteDialogData, IRemoteDownloadDialogData } from "./types.ts";
import type { IPtdData } from "./utils.ts";

/**
 * 由 init.ts 在 `app.provide` 阶段注入的页面上下文数据（站点 id / social site 等）。
 * 使用 InjectionKey 而非字符串 key，避免提供方与使用方拼写漂移。
 */
export const PTD_DATA_KEY: InjectionKey<IPtdData> = Symbol("ptd_data");

/**
 * App.vue 提供的「远程发送到下载器」弹窗共享状态（shallowReactive），
 * 供 App 内部的页面 / 组件读写，避免逐层 props 传递。
 */
export const REMOTE_DOWNLOAD_DIALOG_DATA_KEY: InjectionKey<IRemoteDownloadDialogData> =
  Symbol("remoteDownloadDialogData");

/**
 * App.vue 提供的「高级列表」弹窗共享状态（shallowReactive），
 * 挂载在 App.vue 顶层（位于 v-speed-dial 外部），确保侧边栏按钮与页面内嵌快捷入口均可直接唤起。
 */
export const ADVANCE_LIST_DIALOG_DATA_KEY: InjectionKey<IAdvanceListDialogData> = Symbol("advanceListDialogData");

/**
 * App.vue 提供的「收藏种子」弹窗共享状态（shallowReactive）。
 */
export const FAVORITE_DIALOG_DATA_KEY: InjectionKey<IFavoriteDialogData> = Symbol("favoriteDialogData");

/** 读取页面上下文数据；数据由 init.ts 提供，缺失时回落到空对象（保持原有行为） */
export function usePtdData(): IPtdData {
  return inject(PTD_DATA_KEY, {});
}

/** 读取远程发送弹窗状态；该状态只能由 App.vue 提供，缺失时直接报错以便尽早暴露层级错误 */
export function useRemoteDownloadDialogData(): IRemoteDownloadDialogData {
  const data = inject(REMOTE_DOWNLOAD_DIALOG_DATA_KEY);
  if (!data) {
    throw new Error("[PT-depiler] remoteDownloadDialogData 未提供，应在 App.vue 内部使用该 composable");
  }
  return data;
}

/** 读取高级列表弹窗状态；该状态只能由 App.vue 提供 */
export function useAdvanceListDialogData(): IAdvanceListDialogData {
  const data = inject(ADVANCE_LIST_DIALOG_DATA_KEY);
  if (!data) {
    throw new Error("[PT-depiler] advanceListDialogData 未提供，应在 App.vue 内部使用该 composable");
  }
  return data;
}

/** 读取收藏种子弹窗状态；该状态只能由 App.vue 提供 */
export function useFavoriteDialogData(): IFavoriteDialogData {
  const data = inject(FAVORITE_DIALOG_DATA_KEY);
  if (!data) {
    throw new Error("[PT-depiler] favoriteDialogData 未提供，应在 App.vue 内部使用该 composable");
  }
  return data;
}

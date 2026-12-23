/**
 * 本处存放未使用 pinia 管理的其他 chrome.storage.local 使用到的存储结构类型
 */
import type { TSiteID } from "@ptd/site";
import type { IStoredUserInfo, TSearchSnapshotKey } from "./metadata.ts";
import type { ISearchData } from "./runtime.ts";

export type TUserInfoStorageSchema = Record<TSiteID, Record<string, IStoredUserInfo>>; // 用于存储用户信息
export type TSearchResultSnapshotStorageSchema = Record<TSearchSnapshotKey, ISearchData>; // 用于存储搜索结果快照

export interface IContentScriptPosition {
  x: number;
  y: number;
}

export type THorizontalAnchor = "left" | "center" | "right";
export type TVerticalAnchor = "top" | "center" | "bottom";

/** content-script 初始位置：水平方向 + 垂直方向（仅物理方向，不含 start / end） */
export type TContentScriptAnchor = `${THorizontalAnchor} ${TVerticalAnchor}`;

/** chrome.storage.local["contentScriptPosition"]：各站点拖拽后记住的绝对像素位置 */
export type TContentScriptPositionStorageSchema = Record<TSiteID, IContentScriptPosition>;

/** matchContentScriptPage 返回的位置：已存坐标，或（没有已存位置时）config 里的 initPosition */
export type TContentScriptPosition = TContentScriptAnchor | IContentScriptPosition;

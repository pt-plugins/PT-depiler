import type { Anchor } from "vuetify";

import type { IContentScriptPosition } from "@/shared/types.ts";

/** 侧边栏按钮的默认初始位置（只使用物理方向，不使用 start/end） */
export const DEFAULT_CONTENT_SCRIPT_INIT_POSITION: Anchor = "bottom right";

/** 侧边栏按钮与视窗边缘的间距（px） */
export const CONTENT_SCRIPT_POSITION_MARGIN = 24;

export interface IContentScriptViewportSize {
  width: number;
  height: number;
}

type THorizontalAnchor = "left" | "center" | "right";
type TVerticalAnchor = "top" | "center" | "bottom";

function toPhysicalDirection(direction: string): "top" | "bottom" | "left" | "right" | "center" {
  switch (direction) {
    case "start":
      return "left";
    case "end":
      return "right";
    case "top":
    case "bottom":
    case "left":
    case "right":
      return direction;
    default:
      return "center";
  }
}

/**
 * 解析 Vuetify Anchor 为横 / 纵两个方向的对齐方式。
 * 只认物理方向：`start` / `end` 直接按 `left` / `right` 处理，不做 RTL 换算。
 */
export function parseContentScriptAnchor(anchor: Anchor): {
  horizontal: THorizontalAnchor;
  vertical: TVerticalAnchor;
} {
  const [rawSide = "center", rawAlign] = anchor.trim().split(/\s+/);
  let align = rawAlign;
  if (!align) {
    // 与 Vuetify 的单 token 语义保持一致：top/bottom 默认靠 start(left)，left/right 默认靠 top
    if (rawSide === "top" || rawSide === "bottom") {
      align = "start";
    } else if (["left", "right", "start", "end"].includes(rawSide)) {
      align = "top";
    } else {
      align = "center";
    }
  }

  const side = toPhysicalDirection(rawSide);
  const aligned = toPhysicalDirection(align);

  const horizontal =
    side === "left" || side === "right" ? side : aligned === "left" || aligned === "right" ? aligned : "center";
  const vertical =
    side === "top" || side === "bottom" ? side : aligned === "top" || aligned === "bottom" ? aligned : "center";

  return { horizontal, vertical };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 把 Anchor 解析成 `position: fixed` 元素在视窗内的左上角坐标 */
export function resolveContentScriptAnchor(
  anchor: Anchor,
  viewport: IContentScriptViewportSize,
  element: IContentScriptViewportSize,
  margin = CONTENT_SCRIPT_POSITION_MARGIN,
): IContentScriptPosition {
  const { horizontal, vertical } = parseContentScriptAnchor(anchor);
  const maxX = Math.max(0, viewport.width - element.width);
  const maxY = Math.max(0, viewport.height - element.height);

  const rawX =
    horizontal === "left"
      ? margin
      : horizontal === "right"
        ? viewport.width - element.width - margin
        : (viewport.width - element.width) / 2;
  const rawY =
    vertical === "top"
      ? margin
      : vertical === "bottom"
        ? viewport.height - element.height - margin
        : (viewport.height - element.height) / 2;

  return {
    x: Math.round(clamp(rawX, 0, maxX)),
    y: Math.round(clamp(rawY, 0, maxY)),
  };
}

/** 当前坐标是否完整落在视窗内 */
export function isContentScriptPositionInViewport(
  position: IContentScriptPosition,
  viewport: IContentScriptViewportSize,
  element: IContentScriptViewportSize,
): boolean {
  return (
    Number.isFinite(position.x) &&
    Number.isFinite(position.y) &&
    position.x >= 0 &&
    position.y >= 0 &&
    position.x + element.width <= viewport.width &&
    position.y + element.height <= viewport.height
  );
}

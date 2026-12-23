import type {
  IContentScriptPosition,
  TContentScriptAnchor,
  THorizontalAnchor,
  TVerticalAnchor,
} from "@/shared/types.ts";

/** 侧边栏按钮的默认初始位置（水平方向在前，垂直方向在后） */
export const DEFAULT_CONTENT_SCRIPT_INIT_POSITION: TContentScriptAnchor = "right bottom";

/** 侧边栏按钮与视窗边缘的间距（px） */
export const CONTENT_SCRIPT_POSITION_MARGIN = 24;

export interface IContentScriptViewportSize {
  width: number;
  height: number;
}

/** 解析 content-script Anchor（`<horizontal> <vertical>`）为横 / 纵两个方向的对齐方式 */
export function parseContentScriptAnchor(anchor: TContentScriptAnchor): {
  horizontal: THorizontalAnchor;
  vertical: TVerticalAnchor;
} {
  const [horizontal = "center", vertical = "center"] = anchor.split(" ") as [THorizontalAnchor?, TVerticalAnchor?];
  return { horizontal, vertical };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 把 content-script Anchor 解析成 `position: fixed` 元素在视窗内的左上角坐标 */
export function resolveContentScriptAnchor(
  anchor: TContentScriptAnchor,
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

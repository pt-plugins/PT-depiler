<script setup lang="ts">
import type { IMediaServerItem } from "@ptd/mediaServer";

import MediaServerItemCard from "./MediaServerItemCard.vue";

/**
 * 横向滑动的条目行（继续播放 / 收藏）：统一标题两行，放不下时出现横向滚动条。
 *
 * 两种卡片尺寸：
 * - 收藏：固定卡宽 `cardWidth` + 海报比例 `posterAspect`（2/3），按比例裁切；
 * - 继续播放：海报固定高度 `posterHeight`（168px），宽度按图片原图比例自适应。
 */
defineProps<{
  items: IMediaServerItem[];
  /** 固定卡宽（px） */
  cardWidth?: number;
  /** 海报固定宽高比（数值） */
  posterAspect?: number;
  /** 海报固定高度（px） */
  posterHeight?: number;
}>();

const emit = defineEmits<{
  (e: "detail", item: IMediaServerItem): void;
}>();
</script>

<template>
  <div class="item-row">
    <MediaServerItemCard
      v-for="item in items"
      :key="item.url"
      clamp-title
      :item="item"
      :poster-aspect="posterAspect"
      :poster-height="posterHeight"
      :style="cardWidth ? { width: `${cardWidth}px` } : undefined"
      @detail="emit('detail', $event)"
    />
  </div>
</template>

<style scoped lang="scss">
.item-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding-bottom: 8px;
  overflow-x: auto;
}

.item-row > * {
  flex: 0 0 auto;
}
</style>

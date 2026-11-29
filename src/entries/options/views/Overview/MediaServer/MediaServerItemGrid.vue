<script setup lang="ts">
import type { IMediaServerItem } from "@ptd/mediaServer";

import MediaServerItemCard from "./MediaServerItemCard.vue";

/**
 * 媒体条目瀑布流（搜索结果使用）：CSS 多列排版，卡片高度不一致时也不会出现参差不齐的空洞。
 * 继续播放 / 收藏使用横向滑动的 `MediaServerItemRow`。
 */
withDefaults(
  defineProps<{
    items: IMediaServerItem[];
    /** 是否在卡片标题下显示所属服务器（搜索结果需要，按服务器分组的窗口不需要） */
    showServer?: boolean;
  }>(),
  { showServer: false },
);

const emit = defineEmits<{
  (e: "detail", item: IMediaServerItem): void;
}>();
</script>

<template>
  <div class="masonry-grid">
    <div v-for="item in items" :key="item.url" class="masonry-item">
      <MediaServerItemCard :item="item" :show-server="showServer" @detail="emit('detail', $event)" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.masonry-grid {
  padding: 10px 1% 10px 1%;
  width: 100%;
  height: 100%;

  column-gap: 1rem;

  @media (max-width: 599.98px) {
    column-count: 2;
  }

  @media (min-width: 600px) and (max-width: 959.98px) {
    column-count: 4;
  }

  @media (min-width: 960px) and (max-width: 1279.98px) {
    column-count: 5;
  }

  @media (min-width: 1280px) {
    column-count: 7;
  }
}

.masonry-item {
  break-inside: avoid;
  margin-bottom: 1rem;
}
</style>

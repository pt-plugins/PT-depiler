<script setup lang="ts">
import { ref, watch } from "vue";

/**
 * 媒体库卡片：封面 + 库名，整张卡片是指向服务器上该库原始页面的链接。
 * 服务器没设置库封面（或图片加载失败）时，用库名 + 图标占位。
 */
const props = defineProps<{
  href: string;
  poster?: string;
  title: string;
}>();

const imageFailed = ref(false);

watch(
  () => props.poster,
  () => {
    imageFailed.value = false;
  },
);
</script>

<template>
  <a class="media-server-library-card" :href="href" :title="title" rel="noopener noreferrer nofollow" target="_blank">
    <div class="media-server-library-card__cover">
      <img v-if="poster && !imageFailed" :alt="title" :src="poster" loading="lazy" @error="imageFailed = true" />
      <div v-else class="media-server-library-card__placeholder">
        <v-icon icon="mdi-library-shelves" size="28" />
        <span>{{ title }}</span>
      </div>
    </div>
    <div class="media-server-library-card__name">{{ title }}</div>
  </a>
</template>

<style scoped lang="scss">
.media-server-library-card {
  display: block;
  color: inherit;
  text-decoration: none;
}

.media-server-library-card__cover {
  width: 100%;
  overflow: hidden;
  border-radius: 8px;
  background: linear-gradient(135deg, rgba(var(--v-theme-primary), 0.18), rgba(var(--v-theme-surface-variant), 0.6));
  aspect-ratio: 16 / 9;

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.media-server-library-card__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 100%;
  padding: 8px;
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.7);
  text-align: center;
}

.media-server-library-card__name {
  margin-top: 6px;
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

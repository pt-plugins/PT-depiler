<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { formatBitrate, getMediaServerIcon, getPlayedIcon, type IMediaServerItem } from "@ptd/mediaServer";

import { useMetadataStore } from "@/options/stores/metadata.ts";
import { formatSize } from "@/options/utils.ts";

import { getEpisodeCode } from "./utils.ts";

/**
 * 媒体条目卡片：搜索结果与继续播放 / 收藏共用同一套展示（角标、标题、悬停菜单）。
 *
 * 排版开关：
 * - `showServer`：搜索结果要区分来自哪台服务器，按服务器分组的窗口不需要；
 * - `posterAspect`：固定宽高比并按比例裁切（收藏，2/3 海报）；
 * - `posterHeight`：固定高度、宽度跟原图比例走（继续播放，高 168px 的剧照）；
 * - `clampTitle`：标题固定两行、单行垂直居中（横向滑动行里保持卡片等高）。
 */
const props = withDefaults(
  defineProps<{
    item: IMediaServerItem;
    /** 标题下方是否显示所属服务器（头像 + 名称） */
    showServer?: boolean;
    /** 海报宽高比（数值，如 2 / 3）；给了就按该比例裁切，不给则保持原图比例 */
    posterAspect?: number;
    /** 海报固定高度（px）；给了就固定高、宽度自适应，卡片宽度跟随图片 */
    posterHeight?: number;
    /** 标题是否固定为两行并垂直居中 */
    clampTitle?: boolean;
  }>(),
  { showServer: false, clampTitle: false },
);

const emit = defineEmits<{
  (e: "detail", item: IMediaServerItem): void;
}>();

const { t } = useI18n();
const metadataStore = useMetadataStore();

const imageFailed = ref(false);
watch(
  () => props.item.poster,
  () => {
    imageFailed.value = false;
  },
);

/** 固定宽高比（收藏）：裁切图片填满海报框 */
const posterStyle = computed(() => (props.posterAspect ? { aspectRatio: String(props.posterAspect) } : undefined));

/** 固定高度（继续播放）：只约束高度，宽度交给图片原始比例 */
const posterImageStyle = computed(() => (props.posterHeight ? { height: `${props.posterHeight}px` } : undefined));

/** 没有海报时的占位块：按 2:3 或与固定高度等比例的 16:9 占位 */
const placeholderStyle = computed(() => {
  if (props.posterHeight) {
    return { height: `${props.posterHeight}px`, width: `${Math.round((props.posterHeight * 16) / 9)}px` };
  }
  return { aspectRatio: "2 / 3" };
});

/** 画质摘要（调研 A2）：分辨率 · 码率；没有结构化信息时回退到首个视频流标题 */
function videoSummary(item: IMediaServerItem): string | undefined {
  const video = item.mediaInfo?.video;
  const parts = [video?.resolution, formatBitrate(video?.bitrate)].filter(Boolean) as string[];
  if (parts.length > 0) return parts.join(" · ");
  return item.streams?.filter((s) => s.type === "Video")[0]?.title;
}

/** 色域角标（调研 A2）：SDR 不显示，其余（HDR10 / DolbyVision…）透出原始值 */
function videoRangeBadge(item: IMediaServerItem): string | undefined {
  const range = item.mediaInfo?.video?.videoRange;
  if (!range || /^sdr$/i.test(range)) return undefined;
  return range.toUpperCase();
}

/** 剧集编号（调研 B10）：S01E05（季号缺失时只给 E05） */
function seriesText(item: IMediaServerItem): string | undefined {
  return getEpisodeCode(item);
}

/**
 * 分集条目：单集本身的名字往往只是「第 6 集」这种，单独看不知道是哪部剧，
 * 所以主标题改用剧名，集名作为第二行；电影 / 剧集本身不受影响。
 */
const isEpisodeItem = computed(() => !!props.item.seriesName && (props.item.type ?? "").toLowerCase() === "episode");
const displayTitle = computed(() => (isEpisodeItem.value ? props.item.seriesName! : props.item.name));
const displaySubtitle = computed(() => {
  if (!isEpisodeItem.value) return undefined;
  const episodeName = props.item.name?.trim();
  return episodeName && episodeName !== displayTitle.value ? episodeName : undefined;
});
const fullTitle = computed(() =>
  displaySubtitle.value ? `${displayTitle.value} · ${displaySubtitle.value}` : displayTitle.value,
);
</script>

<template>
  <v-card :class="{ 'item-card--poster-height': !!posterHeight }">
    <v-menu
      :close-on-content-click="false"
      contained
      content-class="media-server-item-overlay"
      location="start center"
      open-on-hover
      origin="start center"
      scrim
    >
      <template #activator="{ props: menuProps, isActive }">
        <div
          v-bind="menuProps"
          class="item-poster"
          :class="{
            'item-poster--aspect': posterAspect !== undefined,
            'item-poster--height': posterHeight !== undefined,
          }"
          :style="posterStyle"
        >
          <div class="item-right-label">
            <!-- 用户状态（观看、喜欢、观看深度，调研 A6） -->
            <v-chip
              v-if="item.user"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="grey-lighten-2"
              label
              size="x-small"
            >
              <v-icon :icon="getPlayedIcon(item.user?.playedPercentage, item.user?.IsPlayed)" color="green" />
              <v-icon :icon="item.user?.IsFavorite ? 'mdi-heart' : 'mdi-heart-outline'" color="red" />
            </v-chip>
          </div>
          <div class="item-left-label">
            <!-- 封装格式 + 画质/码率（调研 A2） -->
            <v-chip
              v-if="item.format"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="light-blue"
              label
              prepend-icon="mdi-aspect-ratio"
              size="x-small"
            >
              {{ item.format?.toUpperCase() }}
              <template v-if="videoSummary(item)"> / {{ videoSummary(item) }}</template>
            </v-chip>
            <br v-if="item.format" />
            <!-- 大小 -->
            <v-chip
              v-if="item.size"
              :variant="isActive ? 'tonal' : 'elevated'"
              label
              prepend-icon="mdi-movie"
              size="x-small"
            >
              {{ formatSize(item.size ?? 0) }}
            </v-chip>
            <!-- 评分（调研 A1） -->
            <v-chip
              v-if="typeof item.rating === 'number'"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="amber"
              label
              prepend-icon="mdi-star"
              size="x-small"
            >
              {{ item.rating.toFixed(1) }}
            </v-chip>
            <!-- 色域（调研 A2） -->
            <v-chip
              v-if="videoRangeBadge(item)"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="deep-orange"
              label
              size="x-small"
            >
              {{ videoRangeBadge(item) }}
            </v-chip>
            <!-- 年份（调研 B8） -->
            <v-chip
              v-if="item.productionYear"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="blue-grey"
              label
              size="x-small"
            >
              {{ item.productionYear }}
            </v-chip>
            <!-- 同片多版本（调研 B9） -->
            <v-chip
              v-if="(item.mediaSourceCount ?? 0) > 1"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="purple"
              label
              size="x-small"
            >
              {{ t("MediaServer.versions", { count: item.mediaSourceCount }) }}
            </v-chip>
            <!-- 剧集编号（调研 B10） -->
            <v-chip
              v-if="seriesText(item)"
              :variant="isActive ? 'tonal' : 'elevated'"
              base-color="indigo"
              label
              size="x-small"
            >
              {{ seriesText(item) }}
            </v-chip>
          </div>

          <img
            v-if="item.poster && !imageFailed"
            class="item-poster__img"
            :alt="item.name"
            :src="item.poster"
            :style="posterImageStyle"
            loading="lazy"
            @error="imageFailed = true"
          />
          <div v-else class="item-poster__placeholder" :style="placeholderStyle">
            <v-icon icon="mdi-movie-open-outline" size="28" />
          </div>
        </div>
      </template>

      <v-btn append-icon="mdi-information-outline" block @click="emit('detail', item)">
        {{ t("MediaServer.detail") }}
      </v-btn>
      <!-- 外部链接（调研 A5：IMDb / TMDb …） -->
      <v-btn
        v-for="externalUrl in item.externalUrls ?? []"
        :key="externalUrl.url"
        :href="externalUrl.url"
        append-icon="mdi-open-in-new"
        block
        rel="noopener noreferrer nofollow"
        target="_blank"
      >
        {{ externalUrl.name }}
      </v-btn>
      <v-btn
        :href="item.url"
        append-icon="mdi-arrow-top-right-bold-box-outline"
        block
        rel="noopener noreferrer nofollow"
        target="_blank"
      >
        {{ t("common.visit") }}
      </v-btn>
    </v-menu>

    <v-card-subtitle
      class="text-center item-caption"
      :class="{ 'item-caption--fixed': clampTitle, 'item-caption--height': posterHeight !== undefined }"
    >
      <a
        :href="item.url"
        :title="fullTitle"
        class="item-title font-weight-bold"
        :class="{ 'item-title--stacked': !!displaySubtitle }"
        target="_blank"
      >
        <span class="item-title__text">{{ displayTitle }}</span>
        <span v-if="displaySubtitle" class="item-subtitle">{{ displaySubtitle }}</span>
      </a>

      <div v-if="showServer && metadataStore.mediaServers[item.server]" class="d-flex justify-center align-center mt-1">
        <v-avatar
          :alt="metadataStore.mediaServers[item.server].name"
          :image="getMediaServerIcon(metadataStore.mediaServers[item.server].type)"
          size="x-small"
        />
        &nbsp; {{ metadataStore.mediaServers[item.server].name }}
      </div>
    </v-card-subtitle>
  </v-card>
</template>

<style scoped lang="scss">
$item-caption-height: 3.2rem;

// 继续播放：高度固定、宽度跟随图片，卡片宽度由图片撑开
.item-card--poster-height {
  width: max-content;
  padding-bottom: $item-caption-height;
}

.item-poster {
  position: relative;
  width: 100%;
  overflow: hidden;
  background: linear-gradient(135deg, rgba(var(--v-theme-primary), 0.18), rgba(var(--v-theme-surface-variant), 0.6));
}

.item-poster__img {
  display: block;
  width: 100%;
  height: auto;
}

// 收藏：按固定宽高比裁切填满
.item-poster--aspect .item-poster__img {
  height: 100%;
  object-fit: cover;
}

// 继续播放：只固定高度，宽度由图片原始比例决定
.item-poster--height {
  width: max-content;
}

.item-poster--height .item-poster__img {
  width: auto;
}

.item-poster__placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.item-caption {
  padding: 4px 6px 8px;
  white-space: normal;
}

// 横向滑动行：标题固定两行、单行垂直居中
.item-caption--fixed {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: $item-caption-height;
  padding: 4px 6px;
}

// 继续播放的卡片宽度由图片决定，标题跟着图片宽度走
.item-caption--height {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
}

.item-title {
  display: block;
  width: 100%;
}

.item-caption--fixed .item-title__text {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

// 分集：剧名 + 集名各一行，都收在固定高度里
.item-title--stacked .item-title__text,
.item-caption--fixed .item-title--stacked .item-title__text {
  display: block;
  overflow: hidden;
  -webkit-line-clamp: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-subtitle {
  display: block;
  max-width: 100%;
  overflow: hidden;
  font-size: 0.75rem;
  font-weight: 400;
  line-height: 1.2;
  color: rgba(var(--v-theme-on-surface), 0.6);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-left-label {
  z-index: 998;
  position: absolute;
  max-width: calc(100% - 50px);
  padding-left: 4px;
  padding-top: 4px;

  :deep(.v-chip__content) {
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
  }
}

.item-right-label {
  z-index: 999;
  position: absolute;
  padding-right: 4px;
  padding-top: 4px;
  right: 0;
}

:deep(.media-server-item-overlay) {
  width: 80%;

  .v-btn + .v-btn {
    margin-top: 8px;
  }
}
</style>

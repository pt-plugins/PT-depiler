<script setup lang="ts">
import { reactive, ref, computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { useDisplay } from "vuetify";

import { socialBuildUrlMap } from "@ptd/social";
import { isPromotionTagName, tagsToPromotion, type ITorrent, type ITorrentTag } from "@ptd/site";
import type { ISocialInformation, TSupportSocialSite } from "@ptd/social/types.ts";

import { useConfigStore } from "@/options/stores/config.ts";
import { sendMessage } from "@/messages.ts";

const { item, showSocial = true } = defineProps<{
  item: Partial<ITorrent>;
  showSocial?: boolean;
}>();

const { t } = useI18n();
const router = useRouter();
const configStore = useConfigStore();
const display = useDisplay();

interface ISocialInformationData extends ISocialInformation {
  loading?: boolean;
}

// @ts-ignore
const socialInformation = reactive<Record<TSupportSocialSite | string, ISocialInformationData>>({});

const tagsExpanded = ref(false);

const visibleTags = computed(() => {
  const tags = item.tags;
  if (!tags || !tags.length) return [];
  const hiddenNames = configStore.searchEntifyControl.hiddenTagNames || [];
  // 「仅 factor」与「不显示」模式下都不再显示优惠标签；其他标签照常显示
  const hidePromotionTags = ["factor", "none"].includes(configStore.searchEntifyControl.promotionDisplay);
  return tags.filter((tag) => !hiddenNames.includes(tag.name) && !(hidePromotionTags && isPromotionTagName(tag.name)));
});

const maxTagCount = computed(() => configStore.searchEntifyControl.maxTagCountBeforeGroup || 0);

const displayedTags = computed(() => {
  if (!maxTagCount.value || maxTagCount.value >= visibleTags.value.length || tagsExpanded.value) {
    return visibleTags.value;
  }
  return visibleTags.value.slice(0, maxTagCount.value);
});

const hasMoreTags = computed(
  () => maxTagCount.value > 0 && visibleTags.value.length > maxTagCount.value && !tagsExpanded.value,
);

const hiddenTagCount = computed(() => visibleTags.value.length - maxTagCount.value);

function tempHideTag(name: string) {
  if (!configStore.searchEntifyControl.hiddenTagNames.includes(name)) {
    configStore.searchEntifyControl.hiddenTagNames = [...configStore.searchEntifyControl.hiddenTagNames, name];
  }
}

/** 优惠标签的数值释义（由 tagsToPromotion 反推），非优惠标签返回 undefined */
function tagTooltip(tag: ITorrentTag): string | undefined {
  const { downloadVolumeFactor, uploadVolumeFactor } = tagsToPromotion([tag]);
  const parts: string[] = [];

  if (downloadVolumeFactor !== undefined) {
    parts.push(
      downloadVolumeFactor === 0
        ? t("SearchEntity.index.tagTooltip.freeDownload")
        : t("SearchEntity.index.tagTooltip.downloadPercent", [Math.round(downloadVolumeFactor * 100)]),
    );
  }

  if (uploadVolumeFactor !== undefined && uploadVolumeFactor !== 1) {
    parts.push(
      uploadVolumeFactor === 0
        ? t("SearchEntity.index.tagTooltip.noUpload")
        : t("SearchEntity.index.tagTooltip.uploadTimes", [uploadVolumeFactor]),
    );
  }

  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function loadSocialInformation(site: TSupportSocialSite) {
  if (item[`ext_${site}`] && !socialInformation[site]) {
    socialInformation[site] = { loading: true } as ISocialInformationData;
    sendMessage("getSocialInformation", { site, sid: item[`ext_${site}`] as unknown as string })
      .then((info) => {
        socialInformation[site] = info;
      })
      .catch(() => {});
  }
}

function doAdvanceSearch(site: TSupportSocialSite, sid: string) {
  const toRoute = { name: "SearchEntity", query: { search: `${site}|${sid}`, flush: 1 } };

  if (configStore.searchEntifyControl.socialInformationSearchOnNewTab) {
    window.open(router.resolve(toRoute).href, "_blank");
  } else {
    router.push(toRoute);
  }
}

function canAdvanceSearch(site: TSupportSocialSite) {
  return site !== "tmdb";
}

const showCover = computed(() => !!item.cover && configStore.searchEntifyControl.showTorrentCover);

/** 标题的展示文本（通过 content-script 拖拽等方式获取的不完整种子可能只有 url / link） */
const titleText = computed(() => item.title ?? item.url ?? item.link ?? "");

/** 标题超长时的显示方式，见 设置 - 搜索 - 种子标题显示方式 */
const titleDisplayMode = computed<"end" | "middle" | "scroll">(() => {
  const mode = configStore.searchEntifyControl.titleDisplayMode;
  return mode === "middle" || mode === "scroll" ? mode : "end";
});

/**
 * 中间省略时尾部保留的字符数：尾部用于查看小组等后缀，宽屏多留一些；
 * 窄屏下标题列只有 32vw，缩短尾部以免把标题开头挤没。
 */
const middleTailLength = computed(() => (display.smAndDown.value ? 14 : 24));

/**
 * 把标题切成「开头 + 结尾」两段，切点尽量落在分隔符上，避免把小组名等后缀切成两半。
 * 空间充足时两段会原样拼回完整标题，不需要额外的省略号。
 */
const middleTitleParts = computed(() => {
  const text = titleText.value;
  const tailLength = middleTailLength.value;
  if (text.length <= tailLength + 8) {
    return { head: text, tail: "" };
  }

  let splitAt = text.length - tailLength;
  const separatorOffset = text.slice(splitAt, splitAt + 8).search(/[\s._()[\]-]/);
  if (separatorOffset !== -1) {
    splitAt += separatorOffset;
  }

  // 两段是独立的 flex item，若切点落在空白上，普通空格会被 CSS 折叠掉（短标题不需省略时也会丢空格）。
  // 把整段空白留给 head（配合 .t_title_middle_head 的 white-space: pre 保留行尾空格），tail 从下一个非空白字符开始。
  while (splitAt < text.length && /\s/.test(text[splitAt])) {
    splitAt++;
  }
  if (splitAt >= text.length) {
    return { head: text, tail: "" };
  }

  return { head: text.slice(0, splitAt), tail: text.slice(splitAt) };
});

/**
 * 尾部文本用 LRE/PDF（U+202A/U+202C）固定为一段 LTR 文本：
 * 外层容器是 direction: rtl（为了让溢出时从左侧省略、保住末尾的小组后缀），
 * 但直接放进 <bdi> 时部分浏览器会把省略号放到右侧、反而裁掉后缀；
 * 用行内 bidi 控制符保持与原文一致的字符顺序，同时保留容器的 RTL 省略方向。
 */
const middleTailText = computed(() => {
  const tail = middleTitleParts.value.tail;
  return tail ? `\u202A${tail}\u202C` : "";
});

/** 滚动模式的时长：标题越长滚得越久，但一次完整滚动控制在 2–5 秒内 */
const scrollDuration = computed(() => `${Math.min(5, Math.max(2, Math.round(titleText.value.length / 20)))}s`);
</script>

<template>
  <v-container :class="{ t_with_cover: showCover }" class="t_main pa-0">
    <!-- 种子自带的封面：缩略图跨标题与副标题两行，悬停显示大图 -->
    <v-menu v-if="showCover" location="end" open-on-hover>
      <template v-slot:activator="{ props }">
        <v-img v-bind="props" :src="item.cover" class="t_cover rounded">
          <template #error>
            <v-icon class="t_cover_error" color="grey" icon="mdi-image-off-outline" />
          </template>
        </v-img>
      </template>
      <v-card>
        <img :src="item.cover" alt="" class="t_cover_preview" />
      </v-card>
    </v-menu>

    <v-row gap="0" class="flex-nowrap">
      <!-- 种子主标题信息 -->
      <span class="text-truncate flex-1-1-0">
        <a
          :href="item.url"
          :title="titleText"
          :class="{
            'text-truncate': titleDisplayMode === 'end' || (titleDisplayMode === 'middle' && !middleTitleParts.tail),
            t_title_middle: titleDisplayMode === 'middle' && middleTitleParts.tail,
            t_title_scroll: titleDisplayMode === 'scroll',
          }"
          class="t_title text-decoration-none text-high-emphasis text-body-large"
          rel="noopener noreferrer nofollow"
          target="_blank"
        >
          <!-- 中间省略：开头可收缩并在末尾显示省略号，结尾（小组后缀）固定保留 -->
          <template v-if="titleDisplayMode === 'middle' && middleTitleParts.tail">
            <span class="t_title_middle_head">{{ middleTitleParts.head }}</span>
            <span class="t_title_middle_tail">{{ middleTailText }}</span>
          </template>
          <!-- 滚动：默认隐藏超出部分，悬停时才往返滚动；标题放得下时由 min-width: 100% 让位移归零 -->
          <span
            v-else-if="titleDisplayMode === 'scroll'"
            class="t_title_scroll_inner"
            :style="{ animationDuration: scrollDuration }"
            >{{ titleText }}</span
          >
          <template v-else>{{ titleText }}</template>
        </a>
      </span>

      <!-- 种子的媒体信息 -->
      <div class="ml-2 flex-0-0">
        <template v-if="showSocial && configStore.searchEntifyControl.showSocialInformation">
          <template v-for="(meta, key) in socialBuildUrlMap" :key="key">
            <!--
              不要移除 close-delay：卡片里是可点击的（搜索 / 访问），而激活它的头像只有 24px，
              指针移向卡片的过程中必然先离开头像（VMenu 默认 closeDelay 仅 250ms，斜向稍慢移动就会超时），
              一旦关闭，浮层内容会被置为 inert（Vuetify 4 起，见 #1454），再也无法重新进入（#1580 / #1582 同类问题）。
              这里留出 800ms 关闭延迟，指针进入卡片后即可取消关闭。
            -->
            <v-menu v-if="item[`ext_${key}`]" :close-delay="800" open-on-hover>
              <template v-slot:activator="{ props }">
                <v-avatar
                  v-bind="props"
                  :image="`/icons/social/${key}.png`"
                  rounded="0"
                  size="x-small"
                  class="ml-1"
                  @click="() => loadSocialInformation(key as TSupportSocialSite)"
                  @mouseenter="() => loadSocialInformation(key as TSupportSocialSite)"
                />
              </template>
              <v-card>
                <v-card-text class="pa-0 py-1">
                  <div class="text-center" style="max-width: 150px">
                    <template v-if="socialInformation[key]?.loading === true">
                      <h3 class="font-weight-bold my-2">Loading....</h3>
                    </template>
                    <template v-else-if="socialInformation[key]?.id">
                      <v-img :src="socialInformation[key]?.poster" class="mb-1" width="150" aspect-ratio="2/3">
                        <template #placeholder>
                          <v-skeleton-loader type="image@2" height="225"></v-skeleton-loader>
                        </template>
                        <template #error>
                          <v-img width="150" src="/icons/movie_placeholder.png" class="mb-1" />
                        </template>
                      </v-img>
                      <h3
                        v-if="socialInformation[key]?.title"
                        class="text-decoration-none text-truncate font-weight-bold"
                        :title="socialInformation[key]?.title"
                      >
                        {{ socialInformation[key]?.title.split(" / ")[0] }}
                      </h3>
                      <p v-if="socialInformation[key]?.ratingScore" class="text-body-small">
                        {{ socialInformation[key].ratingScore }}
                        <span v-if="socialInformation[key]?.ratingCount">
                          from {{ socialInformation[key].ratingCount }} votes
                        </span>
                      </p>
                    </template>
                    <template v-else>
                      <h3 class="font-weight-bold my-2">No Information</h3>
                    </template>

                    <template v-if="canAdvanceSearch(key as TSupportSocialSite)">
                      <v-divider class="my-1" />
                      <v-btn
                        variant="text"
                        block
                        append-icon="mdi-magnify"
                        @click="doAdvanceSearch(key as TSupportSocialSite, item[`ext_${key}`] as string)"
                      >
                        {{ t("common.search") }}
                      </v-btn>
                    </template>

                    <v-divider class="my-1" />
                    <v-btn
                      variant="text"
                      :href="meta(item[`ext_${key}`]! as string)"
                      target="_blank"
                      block
                      rel="noopener noreferrer nofollow"
                      :title="`${key}: ${item[`ext_${key}`]}`"
                      append-icon="mdi-arrow-top-right-bold-box-outline"
                    >
                      {{ t("common.visit") }}
                    </v-btn>
                    <v-divider class="my-1" />
                    <p class="text-body-small mt-1">( {{ key }}: {{ item[`ext_${key}`] }} )</p>
                  </div>
                </v-card-text>
              </v-card>
            </v-menu>
          </template>
        </template>
      </div>
    </v-row>
    <v-row
      gap="0"
      class="flex-nowrap"
      v-if="configStore.searchEntifyControl.showTorrentTag || configStore.searchEntifyControl.showTorrentSubtitle"
    >
      <!-- 种子标签信息 -->
      <div class="flex-0-0">
        <template v-if="configStore.searchEntifyControl.showTorrentTag && item.tags && item.tags.length > 0">
          <v-hover v-for="tag in displayedTags" :key="tag.name" v-slot:default="{ isHovering, props }">
            <v-chip
              v-bind="props"
              :color="tag.color"
              :closable="isHovering as unknown as boolean"
              :title="tagTooltip(tag)"
              class="mr-1"
              label
              size="x-small"
              @click:close="tempHideTag(tag.name)"
            >
              {{ tag.name }}
            </v-chip>
          </v-hover>
          <v-chip
            v-if="hasMoreTags"
            class="mr-1"
            label
            size="x-small"
            color="primary"
            variant="tonal"
            prepend-icon="mdi-arrow-expand-right"
            @click="tagsExpanded = true"
          >
            {{ hiddenTagCount }}
          </v-chip>
        </template>
      </div>

      <!-- 种子副标题信息 -->
      <span
        v-if="configStore.searchEntifyControl.showTorrentSubtitle && item.subTitle"
        :title="item.subTitle"
        class="t_subTitle text-grey text-truncate flex-1-1-0"
      >
        {{ item.subTitle }}
      </span>
    </v-row>
  </v-container>
</template>

<style scoped lang="scss">
// flex item 默认 min-width: auto 会阻止 text-overflow: ellipsis 收缩截断,需显式归零
.t_main .text-truncate.flex-1-1-0 {
  min-width: 0;
}

// 中间省略：开头可收缩并在末尾显示省略号，结尾（小组后缀）固定保留
.t_title_middle {
  display: flex;
  align-items: baseline;
  min-width: 0;
}

.t_title_middle_head {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  // pre 保留切点处的行尾空格，保证两段拼接后与原文一致（nowrap 会把它折叠掉）
  white-space: pre;
}

.t_title_middle_tail {
  flex: 0 0 auto;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  // 尾部超宽时从左端截断（省略号出现在左侧），保证最末尾的小组后缀始终可见；
  // 文本顺序由模板里的 LRE/PDF 控制符维持 LTR（见 middleTailText）
  direction: rtl;
}

// 滚动：默认隐藏超出部分；悬停时按标题长度往返滚动，移开即回到开头（min-width: 100% 让放得下的标题不产生位移）
.t_title_scroll {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  container-type: inline-size;
}

.t_title_scroll_inner {
  display: inline-block;
  min-width: 100%;
  white-space: nowrap;
}

.t_title_scroll:hover .t_title_scroll_inner {
  // linear + 无起始停留：悬停后立即开始滚动；停留/缓动会让长标题在前一两秒看起来“没反应”
  animation: t_title_scroll 12s linear infinite alternate;
}

@keyframes t_title_scroll {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(calc(-100% + 100cqw));
  }
}

// 尊重系统的「减少动态效果」：不滚动，退回末端省略
@media (prefers-reduced-motion: reduce) {
  .t_title_scroll {
    text-overflow: ellipsis;
  }

  .t_title_scroll:hover .t_title_scroll_inner {
    animation: none;
  }

  .t_title_scroll_inner {
    display: inline;
    min-width: 0;
    animation: none;
  }
}

// 有封面时：左列放封面（跨两行），右列依次放标题行与标签/副标题行
.t_main.t_with_cover {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;

  .t_cover {
    grid-row: span 2;
  }
}

// 影视剧海报常见 2:3（876 × 1314）：高度保持 43px，宽度按比例计算并保证至少 30px
.t_cover {
  height: 43px;
  width: calc(43px * 876 / 1314);
  min-width: 30px;
  margin-right: 6px;
}

// Size the preview by viewport height so covers of any source resolution look alike
.t_cover_preview {
  display: block;
  height: clamp(240px, 55vh, 720px);
  width: auto;
  max-width: 60vw;
  object-fit: contain;
}

.t_cover_error {
  width: 100%;
  height: 100%;
}
</style>

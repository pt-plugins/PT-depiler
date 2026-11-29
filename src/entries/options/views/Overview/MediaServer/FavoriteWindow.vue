<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { getMediaServerIcon, type IMediaServerItem } from "@ptd/mediaServer";

import { sendMessage } from "@/messages.ts";

import ItemInformationDialog from "./ItemInformationDialog.vue";
import MediaServerItemRow from "./MediaServerItemRow.vue";
import { isSeriesItemType, useMediaServerGroups } from "./utils.ts";

const { t } = useI18n();

const { groups, refreshGroup } = useMediaServerGroups<IMediaServerItem[]>(async (mediaServerId) => {
  return await sendMessage("getMediaServerFavoriteItems", { mediaServerId, limit: 48 });
});

interface IFavoriteSection {
  key: "movies" | "series";
  items: IMediaServerItem[];
}

/** 与服务器页一致：收藏按「电影 / 剧集」分组；只有剧集类条目才归到「收藏的剧」，其余一律算电影 */
function favoriteSections(items: IMediaServerItem[]): IFavoriteSection[] {
  return [
    { key: "movies", items: items.filter((item) => !isSeriesItemType(item.type)) },
    { key: "series", items: items.filter((item) => isSeriesItemType(item.type)) },
  ];
}

const showItem = ref<IMediaServerItem | null>(null);
const showItemInformationDialog = ref<boolean>(false);

function showItemInformation(item: IMediaServerItem) {
  showItem.value = item;
  showItemInformationDialog.value = true;
}
</script>

<template>
  <div v-if="groups.length === 0" class="text-body-2 text-medium-emphasis">{{ t("MediaServer.noServers") }}</div>

  <section v-for="group in groups" :key="group.serverId" class="mb-6">
    <div class="d-flex align-center mb-2">
      <v-avatar :image="getMediaServerIcon(group.type)" size="22" />
      <span class="ml-2 text-subtitle-1 font-weight-medium">{{ group.name }}</span>
      <v-btn
        class="ml-1"
        density="compact"
        icon="mdi-refresh"
        :loading="group.loading"
        size="x-small"
        :title="t('MediaServer.refresh')"
        variant="text"
        @click="refreshGroup(group.serverId)"
      />
    </div>

    <v-alert v-if="group.error" density="compact" type="error" variant="tonal">
      {{ t("MediaServer.loadFailed", { message: group.error }) }}
    </v-alert>
    <div v-else-if="group.loading" class="text-body-2 text-medium-emphasis">{{ t("MediaServer.loading") }}</div>
    <v-alert v-else-if="!group.data" density="compact" type="info" variant="tonal">
      {{ t("MediaServer.unsupported") }}
    </v-alert>
    <div v-else-if="group.data.length === 0" class="text-body-2 text-medium-emphasis">
      {{ t("MediaServer.favorite.empty") }}
    </div>
    <template v-else>
      <div v-for="section in favoriteSections(group.data)" :key="section.key" class="mb-3">
        <div v-if="section.items.length > 0">
          <div class="text-body-2 text-medium-emphasis mb-2">{{ t(`MediaServer.favorite.${section.key}`) }}</div>
          <MediaServerItemRow
            :card-width="168"
            :items="section.items"
            :poster-aspect="2 / 3"
            @detail="showItemInformation"
          />
        </div>
      </div>
    </template>
  </section>

  <ItemInformationDialog v-model="showItemInformationDialog" :item="showItem as IMediaServerItem" />
</template>

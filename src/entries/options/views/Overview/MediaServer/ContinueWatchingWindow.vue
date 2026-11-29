<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { getMediaServerIcon, type IMediaServerItem } from "@ptd/mediaServer";

import { sendMessage } from "@/messages.ts";

import ItemInformationDialog from "./ItemInformationDialog.vue";
import MediaServerItemRow from "./MediaServerItemRow.vue";
import { useMediaServerGroups } from "./utils.ts";

const { t } = useI18n();

const { groups, refreshGroup } = useMediaServerGroups<IMediaServerItem[]>(async (mediaServerId) => {
  return await sendMessage("getMediaServerResumeItems", { mediaServerId, limit: 24 });
});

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
      {{ t("MediaServer.continueWatching.empty") }}
    </div>
    <!-- 海报高 252px：与收藏卡片（168 × 2:3 = 252）等高，2:3 海报正好也是 168 宽 -->
    <MediaServerItemRow v-else :items="group.data" :poster-height="252" @detail="showItemInformation" />
  </section>

  <ItemInformationDialog v-model="showItemInformationDialog" :item="showItem as IMediaServerItem" />
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { getMediaServerIcon, type IMediaServerLibrary } from "@ptd/mediaServer";

import { sendMessage } from "@/messages.ts";

import MediaServerLibraryCard from "./MediaServerLibraryCard.vue";
import { useMediaServerGroups } from "./utils.ts";

const { t } = useI18n();

const { groups, refreshGroup } = useMediaServerGroups<IMediaServerLibrary[]>(async (mediaServerId) => {
  return await sendMessage("getMediaServerLibraries", { mediaServerId });
});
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
      {{ t("MediaServer.library.empty") }}
    </div>
    <div v-else class="library-grid">
      <MediaServerLibraryCard
        v-for="library in group.data"
        :key="library.id"
        :href="library.url"
        :poster="library.poster"
        :title="library.name"
      />
    </div>
  </section>
</template>

<style scoped lang="scss">
// 满行直接换行（不再横向滚动）
.library-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
}
</style>

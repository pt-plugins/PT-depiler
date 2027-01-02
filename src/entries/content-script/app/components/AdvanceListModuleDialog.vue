<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useWindowSize } from "@vueuse/core";
import { ETorrentStatus, type IParsedTorrentListSection, type ITorrent } from "@ptd/site";
import type { DataTableHeader } from "vuetify";

import { formatDate, formatSize } from "@/options/utils.ts";
import { sendMessage } from "@/messages.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";

import { useRemoteDownloadDialogData } from "../injectionKeys.ts";
import { copyTextToClipboard } from "../utils.ts";

import NavButton from "@/options/components/NavButton.vue";
import TorrentTitleTd from "@/options/components/TorrentTitleTd.vue";

const { t } = useI18n();

const showDialog = defineModel<boolean>();

const { height: windowHeight } = useWindowSize();

const { torrentItems, sections = [] } = defineProps<{
  torrentItems: ITorrent[];
  sections?: IParsedTorrentListSection[];
}>();

const emits = defineEmits<{
  (e: "favorite", torrents: ITorrent[]): void;
}>();

const runtimeStore = useRuntimeStore();
const metadataStore = useMetadataStore();

const activeSectionKey = ref<string>("all");
const hasMultipleSections = computed(() => sections.length > 1);
const currentSection = computed(() => {
  if (sections.length === 1) {
    return sections[0];
  }
  return sections.find((section) => section.key === activeSectionKey.value);
});
const activeTorrents = computed(() => (currentSection.value ? currentSection.value.torrents : torrentItems));

const dialogTitle = computed(() => {
  const baseTitle = t("contentScript.AdvanceListModuleDialog.title", [activeTorrents.value.length]);
  return currentSection.value?.label ? `${currentSection.value.label} · ${baseTitle}` : baseTitle;
});

const hasCategoryCol = computed(() =>
  activeTorrents.value.some((item) => item.category !== undefined && String(item.category).trim() !== ""),
);
const hasSeedersCol = computed(() => activeTorrents.value.some((item) => typeof item.seeders === "number"));
const hasLeechersCol = computed(() => activeTorrents.value.some((item) => typeof item.leechers === "number"));
const hasCompletedCol = computed(() => activeTorrents.value.some((item) => typeof item.completed === "number"));
const hasUploadedCol = computed(() => activeTorrents.value.some((item) => typeof item.uploaded === "number"));
const hasDownloadedCol = computed(() => activeTorrents.value.some((item) => typeof item.downloaded === "number"));
const hasTrueUploadedCol = computed(() => activeTorrents.value.some((item) => typeof item.trueUploaded === "number"));
const hasTrueDownloadedCol = computed(() =>
  activeTorrents.value.some((item) => typeof item.trueDownloaded === "number"),
);
const hasRatioCol = computed(() => activeTorrents.value.some((item) => item.ratio !== undefined && item.ratio !== ""));
const hasSeedingTimeCol = computed(() =>
  activeTorrents.value.some((item) => typeof item.seedingTime === "string" && item.seedingTime.trim() !== ""),
);
const hasLeechingTimeCol = computed(() =>
  activeTorrents.value.some((item) => typeof item.leechingTime === "string" && item.leechingTime.trim() !== ""),
);
const hasCompletedAtCol = computed(() =>
  activeTorrents.value.some((item) => typeof item.completedAt === "number" && item.completedAt > 0),
);
const hasTimeCol = computed(() => activeTorrents.value.some((item) => typeof item.time === "number" && item.time > 0));

const tableHeaders = computed(() => {
  const headers: DataTableHeader[] = [];

  if (hasCategoryCol.value) {
    headers.push({ title: t("SearchEntity.index.table.category"), key: "category", align: "center", maxWidth: 60 });
  }

  headers.push({ title: t("SearchEntity.index.table.title"), key: "title", align: "start", maxWidth: 400 });
  headers.push({ title: t("SearchEntity.index.table.size"), key: "size", align: "end", minWidth: 60 });

  if (hasSeedersCol.value) {
    headers.push({ title: t("SearchEntity.index.table.seeders"), key: "seeders", align: "end", minWidth: 40 });
  }
  if (hasLeechersCol.value) {
    headers.push({ title: t("SearchEntity.index.table.leechers"), key: "leechers", align: "end", minWidth: 40 });
  }
  if (hasCompletedCol.value) {
    headers.push({ title: t("SearchEntity.index.table.completed"), key: "completed", align: "end", minWidth: 40 });
  }
  if (hasUploadedCol.value) {
    headers.push({ title: t("levelRequirement.uploaded"), key: "uploaded", align: "end", minWidth: 70 });
  }
  if (hasDownloadedCol.value) {
    headers.push({ title: t("levelRequirement.downloaded"), key: "downloaded", align: "end", minWidth: 70 });
  }
  if (hasTrueUploadedCol.value) {
    headers.push({ title: t("levelRequirement.trueUploaded"), key: "trueUploaded", align: "end", minWidth: 70 });
  }
  if (hasTrueDownloadedCol.value) {
    headers.push({ title: t("levelRequirement.trueDownloaded"), key: "trueDownloaded", align: "end", minWidth: 70 });
  }
  if (hasRatioCol.value) {
    headers.push({ title: t("levelRequirement.ratio"), key: "ratio", align: "end", minWidth: 55 });
  }
  if (hasSeedingTimeCol.value) {
    headers.push({ title: t("levelRequirement.seedingTime"), key: "seedingTime", align: "center", minWidth: 75 });
  }
  if (hasLeechingTimeCol.value) {
    headers.push({
      title: t("contentScript.AdvanceListModuleDialog.leechingTime"),
      key: "leechingTime",
      align: "center",
      minWidth: 75,
    });
  }
  if (hasCompletedAtCol.value) {
    headers.push({
      title: t("contentScript.AdvanceListModuleDialog.completedAt"),
      key: "completedAt",
      align: "center",
      minWidth: 80,
    });
  }
  if (hasTimeCol.value) {
    headers.push({ title: t("SearchEntity.index.table.time"), key: "time", align: "center", minWidth: 80 });
  }

  return headers;
});

function formatRatio(ratio: number | string | undefined): string {
  if (ratio === undefined || ratio === "") return "-";
  if (ratio === Infinity) return "∞";
  if (typeof ratio === "number") return Number.isFinite(ratio) ? ratio.toFixed(2) : "-";
  return ratio;
}

const selectedTorrentIds = ref<ITorrent["id"][]>([]);
const selectedTorrents = computed(() => activeTorrents.value.filter((x) => selectedTorrentIds.value.includes(x.id)));
const hasSelectedTorrent = computed(() => selectedTorrentIds.value.length > 0);
const selectedTorrentsCount = computed(() => selectedTorrentIds.value.length);
const selectedTorrentsSize = computed(() =>
  selectedTorrents.value.reduce((acc, torrent) => acc + (torrent.size ?? 0), 0),
);

watch(activeSectionKey, () => {
  selectedTorrentIds.value = activeTorrents.value.map((x) => x.id);
});

watch(showDialog, (visible) => {
  if (visible) {
    activeSectionKey.value = sections.length === 1 ? sections[0].key : "all";
    selectedTorrentIds.value = activeTorrents.value.map((x) => x.id);
  }
});

const localDownloadMultiStatus = ref<boolean>(false);
async function handleLocalDownloadMulti() {
  localDownloadMultiStatus.value = true;
  for (const torrent of selectedTorrents.value) {
    await sendMessage("downloadTorrent", { torrent, downloaderId: "local" });
  }
  localDownloadMultiStatus.value = false;
}

const linkCopyMultiStatus = ref<boolean>(false);
async function handleLinkCopyMulti() {
  linkCopyMultiStatus.value = true;
  const downloadUrls = [] as string[];

  try {
    for (const torrent of selectedTorrents.value) {
      const downloadUrl = await sendMessage("getTorrentDownloadLink", torrent);
      downloadUrls.push(downloadUrl);
    }

    const copied = await copyTextToClipboard(downloadUrls.join("\n").trim());
    runtimeStore.showSnackbar(copied ? t("contentScript.copyLinkSuccess") : t("contentScript.copyLinkFailed"), {
      color: copied ? "success" : "error",
    });
  } catch (e) {
    runtimeStore.showSnackbar(t("contentScript.copyLinkFailed"), { color: "error" });
  } finally {
    linkCopyMultiStatus.value = false;
  }
}

const remoteDownloadDialogData = useRemoteDownloadDialogData();

function handleRemoteDownloadMulti(isDefaultSend = false) {
  remoteDownloadDialogData.torrents = selectedTorrents.value;
  remoteDownloadDialogData.isDefaultSend = isDefaultSend;
  remoteDownloadDialogData.show = true;
}

// 收藏勾选的种子（由外层打开收藏对话框，避免对话框嵌套）
function handleFavoriteMulti() {
  emits("favorite", selectedTorrents.value);
}

function handleSelectSeeders() {
  selectedTorrentIds.value = activeTorrents.value.filter((item) => item.seeders).map((x) => x.id);
}

function handleSelectNotSeeding() {
  selectedTorrentIds.value = activeTorrents.value
    .filter(
      (item) =>
        item.status !== undefined && ![ETorrentStatus.seeding, ETorrentStatus.downloading].includes(item.status!),
    )
    .map((x) => x.id);
}

function enterDialog() {
  activeSectionKey.value = sections.length === 1 ? sections[0].key : "all";
  selectedTorrentIds.value = activeTorrents.value.map((x) => x.id);
}
</script>

<template>
  <v-dialog v-model="showDialog" max-width="1200" scrollable @after-enter="enterDialog">
    <v-card>
      <v-card-title class="pa-0">
        <v-toolbar color="blue-grey-darken-2">
          <v-toolbar-title>{{ dialogTitle }}</v-toolbar-title>
          <template #append>
            <v-btn icon="mdi-close" :title="t('common.dialog.close')" @click="showDialog = false" />
          </template>
        </v-toolbar>
      </v-card-title>
      <v-card-text class="overflow-y-hidden">
        <v-chip-group v-if="hasMultipleSections" v-model="activeSectionKey" class="mb-1" color="primary" mandatory>
          <v-chip label size="small" value="all" variant="tonal">
            {{ t("contentScript.AdvanceListModuleDialog.allSections") }} ({{ torrentItems.length }})
          </v-chip>
          <v-chip
            v-for="section in sections"
            :key="section.key"
            :value="section.key"
            label
            size="small"
            variant="tonal"
          >
            {{ section.label }} ({{ section.torrents.length }})
          </v-chip>
        </v-chip-group>

        <NavButton
          v-if="hasSeedersCol"
          icon="mdi-inbox-arrow-up"
          :text="t('contentScript.AdvanceListModuleDialog.selectSeeders')"
          color="light-blue"
          @click="handleSelectSeeders"
        />
        <NavButton
          icon="mdi-download-off"
          :text="t('contentScript.AdvanceListModuleDialog.selectNotSeeding')"
          color="light-blue"
          @click="handleSelectNotSeeding"
        />
        <v-data-table-virtual
          v-model="selectedTorrentIds"
          :headers="tableHeaders"
          :height="windowHeight - (hasMultipleSections ? 304 : 256)"
          :items="activeTorrents"
          class="search-entity-table table-stripe table-header-no-wrap table-no-ext-padding"
          fixed-header
          hover
          item-value="id"
          show-select
        >
          <template #item.title="{ item }">
            <TorrentTitleTd :item="item" :show-social="false" />
          </template>

          <!-- 种子大小 -->
          <template #item.size="{ item }">
            <span class="t_size text-no-wrap">{{ formatSize(item.size ?? 0) }}</span>
          </template>

          <template #item.seeders="{ item }">
            <span>{{ item.seeders ?? "-" }}</span>
          </template>

          <template #item.leechers="{ item }">
            <span>{{ item.leechers ?? "-" }}</span>
          </template>

          <template #item.completed="{ item }">
            <span>{{ item.completed ?? "-" }}</span>
          </template>

          <template #item.uploaded="{ item }">
            <span class="text-no-wrap">{{ typeof item.uploaded === "number" ? formatSize(item.uploaded) : "-" }}</span>
          </template>

          <template #item.downloaded="{ item }">
            <span class="text-no-wrap">{{
              typeof item.downloaded === "number" ? formatSize(item.downloaded) : "-"
            }}</span>
          </template>

          <template #item.trueUploaded="{ item }">
            <span class="text-no-wrap">{{
              typeof item.trueUploaded === "number" ? formatSize(item.trueUploaded) : "-"
            }}</span>
          </template>

          <template #item.trueDownloaded="{ item }">
            <span class="text-no-wrap">{{
              typeof item.trueDownloaded === "number" ? formatSize(item.trueDownloaded) : "-"
            }}</span>
          </template>

          <template #item.ratio="{ item }">
            <span class="text-no-wrap">{{ formatRatio(item.ratio) }}</span>
          </template>

          <template #item.seedingTime="{ item }">
            <span class="text-no-wrap">{{ item.seedingTime || "-" }}</span>
          </template>

          <template #item.leechingTime="{ item }">
            <span class="text-no-wrap">{{ item.leechingTime || "-" }}</span>
          </template>

          <template #item.completedAt="{ item }">
            <span class="t_time text-no-wrap">
              {{ item.completedAt ? formatDate(item.completedAt) : "-" }}
            </span>
          </template>

          <template #item.time="{ item }">
            <span class="t_time text-no-wrap">
              {{ item.time ? formatDate(item.time) : "-" }}
            </span>
          </template>
        </v-data-table-virtual>
      </v-card-text>
      <v-divider />
      <v-card-actions>
        <v-spacer />
        <span v-show="hasSelectedTorrent">{{
          t("contentScript.AdvanceListModuleDialog.selectedInfo", [
            selectedTorrentsCount,
            formatSize(selectedTorrentsSize),
          ])
        }}</span>

        <NavButton
          :disabled="!hasSelectedTorrent"
          :loading="localDownloadMultiStatus"
          color="light-blue"
          icon="mdi-content-save-all"
          :text="t('downloaderLabel.localDownload')"
          @click="handleLocalDownloadMulti"
        />

        <NavButton
          :disabled="!hasSelectedTorrent"
          :loading="linkCopyMultiStatus"
          color="light-blue"
          icon="mdi-content-copy"
          :text="t('contentScript.copyLink')"
          @click="handleLinkCopyMulti"
        />

        <NavButton
          :disabled="!hasSelectedTorrent"
          key="remote_download_multi"
          color="light-blue"
          icon="mdi-cloud-download"
          :text="t('contentScript.pushTo')"
          @click="() => handleRemoteDownloadMulti()"
        />

        <NavButton
          v-if="metadataStore.defaultDownloader?.id"
          key="remote_download_multi_default"
          :disabled="!hasSelectedTorrent"
          color="light-blue"
          icon="mdi-download"
          :text="t('contentScript.pushToDefault')"
          @click="() => handleRemoteDownloadMulti(true)"
        />

        <NavButton
          :disabled="!hasSelectedTorrent"
          color="amber"
          icon="mdi-star-plus"
          :text="t('contentScript.favoriteTorrents')"
          @click="handleFavoriteMulti"
        />
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped lang="scss"></style>

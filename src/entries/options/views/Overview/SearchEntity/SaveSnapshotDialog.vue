<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { useMetadataStore } from "@/options/stores/metadata.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { formatDate } from "@/options/utils.ts";

const { t } = useI18n();

const showDialog = defineModel<boolean>();

const props = defineProps<{
  /** 当前结果页的筛选词，随快照一起保存（ #1480 ） */
  filter?: string;
}>();

const metadataStore = useMetadataStore();
const runtimeStore = useRuntimeStore();

const snapshotName = computed(
  () =>
    "[" +
    metadataStore.getSearchSolutionName(runtimeStore.search.searchPlanKey) +
    "] " +
    runtimeStore.search.searchKey +
    " (" +
    formatDate(runtimeStore.search.startAt) +
    ")",
);

function saveSearchSnapshotData() {
  metadataStore.saveSearchSnapshotData(snapshotName.value, props.filter);
  showDialog.value = false;
}
</script>

<template>
  <v-dialog v-model="showDialog" width="500">
    <v-card>
      <v-card-title class="pa-0">
        <v-toolbar color="cyan-darken-2">
          <v-toolbar-title>{{ t("SearchEntity.index.action.saveSnapshot") }}</v-toolbar-title>
          <template #append>
            <v-btn icon="mdi-close" :title="t('common.dialog.close')" @click="showDialog = false" />
          </template>
        </v-toolbar>
        <v-spacer />
      </v-card-title>
      <v-divider />
      <v-card-text>
        <v-text-field
          v-model="snapshotName"
          density="compact"
          hide-details
          variant="outlined"
          :label="t('SearchEntity.SaveSnapshotDialog.snapshotName')"
        ></v-text-field>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn color="primary" @click="saveSearchSnapshotData">{{ t("common.save") }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped lang="scss"></style>

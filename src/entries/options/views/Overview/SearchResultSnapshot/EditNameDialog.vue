<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";

import { useMetadataStore } from "@/options/stores/metadata.ts";
import { type TSearchSnapshotKey } from "@/shared/types.ts";

const { t } = useI18n();

const showDialog = defineModel<boolean>();

const props = defineProps<{
  editId: TSearchSnapshotKey;
}>();

const metadataStore = useMetadataStore();
const snapshotName = ref("");
const snapshotFilter = ref("");

function saveSearchSnapshotData() {
  metadataStore.editSearchSnapshotMetadata(props.editId, {
    name: snapshotName.value,
    filter: snapshotFilter.value,
  });
  showDialog.value = false;
}

function dialogEnter() {
  const snapshot = metadataStore.snapshots[props.editId];
  snapshotName.value = snapshot?.name ?? "";
  snapshotFilter.value = snapshot?.filter ?? "";
}

function dialogLeave() {
  snapshotName.value = "";
  snapshotFilter.value = "";
}
</script>

<template>
  <v-dialog
    v-model="showDialog"
    width="500"
    @after-enter="() => props.editId && dialogEnter()"
    @after-leave="dialogLeave"
  >
    <v-card>
      <v-card-title class="pa-0">
        <v-toolbar color="cyan-darken-2">
          <v-toolbar-title>{{ t("SearchResultSnapshot.EditNameDialog.title") }}</v-toolbar-title>
          <template #append>
            <v-btn icon="mdi-close" :title="t('common.dialog.close')" @click="showDialog = false" />
          </template>
        </v-toolbar>
      </v-card-title>
      <v-divider />
      <v-card-text>
        <v-text-field
          v-model="snapshotName"
          density="compact"
          hide-details
          variant="outlined"
          :label="t('SearchResultSnapshot.EditNameDialog.snapshotName')"
        ></v-text-field>
        <v-text-field
          v-model="snapshotFilter"
          class="mt-4"
          density="compact"
          persistent-hint
          variant="outlined"
          :hint="t('SearchResultSnapshot.EditNameDialog.filterHint')"
          :label="t('SearchResultSnapshot.EditNameDialog.filter')"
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

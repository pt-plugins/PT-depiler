<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { ref, shallowRef } from "vue";
import { isEmpty } from "es-toolkit/compat";
import { zipBlobToBackupData } from "@ptd/backupServer/utils.ts";
import type { IBackupData } from "@ptd/backupServer";
import { useRouter } from "vue-router";

import { useConfigStore } from "@/options/stores/config.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { sendMessage } from "@/messages.ts";
import { BackupFields, type TBackupFields, type IRestoreOptions } from "@/shared/types.ts";

const showDialog = defineModel<boolean>();
const { t } = useI18n();
const router = useRouter();

type TRestoreMetaData = { type: "file" } | { type: "remote"; server: string; path: string };

const { restoreMetadata = { type: "file" } } = defineProps<{
  restoreMetadata?: TRestoreMetaData;
}>();

const currentStep = ref<TRestoreMetaData["type"] | "restore">("file");
const decryptKey = ref<string>("");
const showDecryptKey = ref<boolean>(false);
const isDecryptKeyValid = ref<boolean>(true);

const restoreData = shallowRef<IBackupData>();
const restoreOptions = ref<IRestoreOptions>({
  fields: [],
  expandCookieMinutes: 0,
  keepExistUserInfo: true,
});

const configStore = useConfigStore();
const runtimeStore = useRuntimeStore();

function buildBackupOptions() {
  restoreOptions.value = {
    fields: Object.keys(restoreData.value?.manifest?.files ?? {}) as TBackupFields[],
    expandCookieMinutes: 0,
    keepExistUserInfo: true,
  };
  currentStep.value = "restore";
}

/**
 * 如果是本地的文件，我们直接在 options 中解析，如果是服务器的文件，我们则在 offscreen 中解析
 */

const backupFile = shallowRef<File>();
function loadLocalBackupFile() {
  zipBlobToBackupData(backupFile.value as Blob, decryptKey.value)
    .then((data) => {
      restoreData.value = data;
      isDecryptKeyValid.value = true;
      buildBackupOptions();
    })
    .catch((err) => {
      console.error(err);
      restoreData.value = undefined;
      isDecryptKeyValid.value = false;
      runtimeStore.showSnackbar(t("SetBackup.RestoreDialog.loadFailure", { error: err }), { color: "error" });
    });
}

const isLoadingRemoteBackupFile = ref<boolean>(false);
function loadRemoteBackupFile() {
  if (restoreMetadata.type === "remote") {
    isLoadingRemoteBackupFile.value = true;
    sendMessage("getRemoteBackupData", {
      backupServerId: restoreMetadata.server,
      path: restoreMetadata.path,
      decryptKey: decryptKey.value,
    })
      .then((data) => {
        restoreData.value = data;
        buildBackupOptions();
      })
      .catch((err) => {
        runtimeStore.showSnackbar(t("SetBackup.RestoreDialog.loadFailure", { error: err }), { color: "error" });
        console.error(err);
        isDecryptKeyValid.value = false;
      })
      .finally(() => {
        isLoadingRemoteBackupFile.value = false;
      })
      .catch(() => {});
  }
}

function extractVersion(str: string = "") {
  const regex = /v(\d+\.\d+\.\d+\.\d+)/;
  const match = str.match(regex);
  return match ? match[1] : null;
}

/**
 *
 * 比较两个版本号字符串
 *
 * inputV1 < inputV2 返回 -1
 * inputV1 = inputV2 返回 0
 * inputV1 > inputV2 返回 1
 *
 */
function compareVersion(inputV1?: string, inputV2?: string) {
  const v1 = extractVersion(inputV1);
  const v2 = extractVersion(inputV2);

  if (!v1 || !v2) return null;

  const parts1 = v1.split(".").map(Number);
  const parts2 = v2.split(".").map(Number);
  const maxLength = Math.max(parts1.length, parts2.length);

  for (let i = 0; i < maxLength; i++) {
    const num1 = parts1[i] || 0;
    const num2 = parts2[i] || 0;

    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }

  return 0;
}

const isDoingRestore = ref<boolean>(false);
function doRestore() {
  isDoingRestore.value = true;

  // 检查 version 字段
  if (!restoreData.value?.manifest?.version) {
    runtimeStore.showSnackbar(t("SetBackup.RestoreDialog.missingVersion"), { color: "error" });
    isDoingRestore.value = false;
    return;
  }

  let warnRestore = compareVersion(restoreData.value.manifest.version, __EXT_VERSION__) == 1;
  if (!warnRestore || confirm(t("SetBackup.RestoreDialog.versionWarning"))) {
    sendMessage("restoreBackupData", { restoreData: restoreData.value!, restoreOptions: restoreOptions.value })
      .then(() => {
        runtimeStore.showSnackbar(t("SetBackup.RestoreDialog.success"), { color: "success" });
        showDialog.value = false;
      })
      .catch((err) => {
        runtimeStore.showSnackbar(t("SetBackup.RestoreDialog.failure", { error: err }), { color: "error" });
        console.error(err);
      })
      .finally(() => {
        isDoingRestore.value = false;
      })
      .catch(() => {});
  }
}

function convertIsoDurationToMinutes(duration: string): number {
  const regex = /P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/;
  const match = duration.match(regex);

  if (!match) {
    throw new Error(`Invalid ISO 8601 duration format: ${duration}`);
  }

  const [, years, months, weeks, days, hours, minutes, seconds] = match;

  // 转换各时间单位为分钟
  const minutesFromYears = years ? parseInt(years, 10) * 365 * 24 * 60 : 0;
  const minutesFromMonths = months ? parseInt(months, 10) * 30 * 24 * 60 : 0; // 近似值，每月按30天计算
  const minutesFromWeeks = weeks ? parseInt(weeks, 10) * 7 * 24 * 60 : 0;
  const minutesFromDays = days ? parseInt(days, 10) * 24 * 60 : 0;
  const minutesFromHours = hours ? parseInt(hours, 10) * 60 : 0;
  const minutesFromMinutes = minutes ? parseInt(minutes, 10) : 0;
  const minutesFromSeconds = seconds ? parseInt(seconds, 10) / 60 : 0;

  // 计算总分钟数
  return (
    minutesFromYears +
    minutesFromMonths +
    minutesFromWeeks +
    minutesFromDays +
    minutesFromHours +
    minutesFromMinutes +
    minutesFromSeconds
  );
}

function resetDialog() {
  currentStep.value = restoreMetadata.type;
  decryptKey.value = configStore.backup.encryptionKey ?? "";

  restoreData.value = undefined;
  if (restoreMetadata.type === "file") {
    backupFile.value = undefined;
  } else if (restoreMetadata.type == "remote") {
    loadRemoteBackupFile();
  }
}

function goToPtppImport() {
  router.push({ name: "SetBaseBackup" });
  showDialog.value = false;
}
</script>

<template>
  <v-dialog v-model="showDialog" :persistent="isDoingRestore" max-width="800" scrollable @after-enter="resetDialog">
    <v-card>
      <v-card-title class="pa-0">
        <v-toolbar color="blue-grey-darken-2">
          <v-toolbar-title>{{ t("SetBackup.RestoreDialog.title") }}</v-toolbar-title>
        </v-toolbar>
      </v-card-title>
      <v-divider />
      <v-card-text>
        <v-alert class="mb-3" type="info" variant="tonal">
          <span>{{ t("SetBackup.RestoreDialog.ptppPrompt") }}</span>
          <template #append>
            <v-btn color="primary" size="small" variant="outlined" prepend-icon="mdi-import" @click="goToPtppImport">
              {{ t("SetBackup.RestoreDialog.ptppImport") }}
            </v-btn>
          </template>
        </v-alert>
        <v-window v-model="currentStep">
          <v-window-item value="file" eager>
            <v-file-input
              v-model="backupFile"
              accept="application/zip"
              :label="t('SetBackup.RestoreDialog.selectFile')"
              :placeholder="t('SetBackup.RestoreDialog.selectFile')"
              show-size
              @update:model-value="loadLocalBackupFile"
            />
            <v-text-field
              v-model="decryptKey"
              :append-icon="showDecryptKey ? 'mdi-eye' : 'mdi-eye-off'"
              :type="showDecryptKey ? 'text' : 'password'"
              :label="t('SetBackup.RestoreDialog.decryptKey')"
              @click:append="showDecryptKey = !showDecryptKey"
            />
            <v-btn
              v-if="!isDecryptKeyValid"
              :disabled="!backupFile"
              prepend-icon="mdi-cached"
              block
              color="warning"
              :text="t('SetBackup.RestoreDialog.retry')"
              @click="loadLocalBackupFile"
            />
          </v-window-item>
          <v-window-item value="remote" eager>
            <v-text-field
              v-model="decryptKey"
              :append-icon="showDecryptKey ? 'mdi-eye' : 'mdi-eye-off'"
              :type="showDecryptKey ? 'text' : 'password'"
              :label="t('SetBackup.RestoreDialog.decryptKey')"
              @click:append="showDecryptKey = !showDecryptKey"
            />
            <v-btn
              v-if="!isDecryptKeyValid"
              :loading="isLoadingRemoteBackupFile"
              prepend-icon="mdi-cached"
              block
              color="warning"
              :text="t('SetBackup.RestoreDialog.retry')"
              @click="loadRemoteBackupFile"
            />
          </v-window-item>
          <v-window-item value="restore">
            <v-label>{{ t("SetBackup.RestoreDialog.restoreOptions") }}</v-label>
            <v-row no-gutters>
              <v-col v-for="backupField in BackupFields" :key="backupField" cols="12" md="4">
                <v-switch
                  v-model="restoreOptions.fields"
                  :label="t(`SetBackup.fields.${backupField}`)"
                  :value="backupField"
                  color="success"
                  :disabled="!restoreData?.manifest?.files?.[backupField]"
                  hide-details
                />
              </v-col>
            </v-row>

            <v-number-input
              v-model="restoreOptions.expandCookieMinutes"
              :label="t('SetBackup.RestoreDialog.expandCookieMinutes')"
              :disabled="!restoreOptions.fields?.includes('cookies')"
              persistent-hint
              :min="0"
              :step="1"
            >
              <template #details>
                <v-chip
                  v-for="minutes in ['PT30M', 'PT1H', 'PT12H', 'P1D', 'P1W', 'P1M', 'P6M', 'P1Y']"
                  :key="minutes"
                  class="mr-1"
                  size="small"
                  @click="() => (restoreOptions.expandCookieMinutes = convertIsoDurationToMinutes(minutes))"
                >
                  {{ minutes }}
                </v-chip>
              </template>
            </v-number-input>

            <v-switch
              v-model="restoreOptions.keepExistUserInfo"
              color="success"
              :label="t('SetBackup.RestoreDialog.keepExistUserInfo')"
            />
          </v-window-item>
        </v-window>
      </v-card-text>
      <v-divider />
      <v-card-actions>
        <v-spacer />
        <v-btn
          :disabled="isDoingRestore"
          color="error"
          prepend-icon="mdi-close-circle"
          variant="text"
          @click="showDialog = false"
        >
          {{ t("common.dialog.cancel") }}
        </v-btn>
        <v-btn
          v-if="currentStep == 'restore'"
          color="blue-darken-1"
          prepend-icon="mdi-chevron-left"
          variant="text"
          @click="currentStep = restoreMetadata.type"
        >
          {{ t("common.dialog.prev") }}
        </v-btn>
        <v-btn
          v-if="currentStep != 'restore'"
          :disabled="isEmpty(restoreData)"
          append-icon="mdi-chevron-right"
          color="blue-darken-1"
          variant="text"
          @click="currentStep = 'restore'"
        >
          {{ t("common.dialog.next") }}
        </v-btn>
        <v-btn
          v-if="currentStep == 'restore'"
          :loading="isDoingRestore"
          color="success"
          prepend-icon="mdi-import"
          variant="text"
          @click="doRestore"
        >
          {{ t("common.dialog.ok") }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped lang="scss"></style>

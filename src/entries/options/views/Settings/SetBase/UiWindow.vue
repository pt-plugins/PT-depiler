<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { supportSocialSite } from "@ptd/social";
import type { Anchor } from "vuetify";

import { supportTheme } from "@/shared/types.ts";
import { definedLangMetaData } from "@/options/plugins/i18n.ts";
import { sendMessage } from "@/messages.ts";

import { useConfigStore } from "@/options/stores/config.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";
import { isEmpty } from "es-toolkit/compat";

const { t } = useI18n();
const configStore = useConfigStore();
const metadataStore = useMetadataStore();
const runtimeStore = useRuntimeStore();

const tableActionColumnPositionItems = computed(() => [
  { title: t("SetBase.ui.tableActionColumnPositionStart"), value: "start" as const },
  { title: t("SetBase.ui.tableActionColumnPositionEnd"), value: "end" as const },
]);

const socialSiteItems = computed(() =>
  supportSocialSite.map((site) => ({ title: t(`SetBase.ui.socialSiteName.${site}`), value: site })),
);

// 只提供物理方向（left / right / top / bottom / center），不使用逻辑方向 start / end
const contentScriptInitPositionOptions: { value: Anchor; key: string }[] = [
  { value: "top left", key: "topLeft" },
  { value: "top center", key: "topCenter" },
  { value: "top right", key: "topRight" },
  { value: "left center", key: "leftCenter" },
  { value: "center", key: "center" },
  { value: "right center", key: "rightCenter" },
  { value: "bottom left", key: "bottomLeft" },
  { value: "bottom center", key: "bottomCenter" },
  { value: "bottom right", key: "bottomRight" },
];

const contentScriptInitPositionItems = computed(() =>
  contentScriptInitPositionOptions.map(({ value, key }) => ({
    title: t(`SetBase.ui.initPositionItems.${key}`),
    value,
  })),
);

const isResettingContentScriptPosition = ref(false);

async function resetContentScriptPosition() {
  if (isResettingContentScriptPosition.value) {
    return;
  }
  isResettingContentScriptPosition.value = true;
  try {
    // 空 path 表示整份替换：清空所有站点记住的拖拽位置，之后各站点按 initPosition 显示
    await sendMessage("patchExtStorage", {
      ops: [{ storage: "contentScriptPosition", path: [], value: {} }],
      immediate: true,
    });
    runtimeStore.showSnackbar(t("SetBase.ui.resetPositionSuccess"), { color: "success" });
  } finally {
    isResettingContentScriptPosition.value = false;
  }
}

function initContentScriptExceptionSites() {
  Object.keys(metadataStore.sites).forEach((site) => {
    if (typeof metadataStore.sites[site].allowContentScript === "undefined") {
      metadataStore.sites[site].allowContentScript = true;
    }
  });
  metadataStore.$save();
}

function beforeSave() {
  // 对从低版本升级上来的用户，在启用例外站点时，补全缺失选项
  if (
    configStore.contentScript.enabled &&
    configStore.contentScript.allowExceptionSites &&
    !isEmpty(metadataStore.sites)
  ) {
    initContentScriptExceptionSites();
  }
}

defineExpose({
  beforeSave,
});
</script>

<template>
  <v-row>
    <v-col md="10" lg="8">
      <!-- 插件语言设置 -->
      <v-select v-model="configStore.lang" :label="t('SetBase.ui.changeLanguage')" :items="definedLangMetaData" />

      <!-- 明亮模式设置 -->
      <v-select v-model="configStore.theme" :label="t('SetBase.ui.displayMode.index')" :items="supportTheme">
        <template #selection="{ item }">
          {{ t("SetBase.ui.displayMode." + item) }}
        </template>

        <template #item="{ item, props }">
          <v-list-item v-bind="props" :title="t('SetBase.ui.displayMode.' + item)" />
        </template>
      </v-select>

      <v-switch
        v-model="configStore.showReleaseNoteOnVersionChange"
        color="success"
        hide-details
        :label="t('SetBase.ui.showReleaseNote')"
      />

      <v-switch
        v-model="configStore.autoToggleNavBarOnDisplayChange"
        color="success"
        hide-details
        :label="t('SetBase.ui.autoToggleNavBarOnDisplayChange')"
      >
        <template #append>
          <v-tooltip max-width="400" location="bottom">
            <template v-slot:activator="{ props }">
              <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
            </template>
            {{ t("SetBase.ui.autoToggleNavBarOnDisplayChangeNote") }}
          </v-tooltip>
        </template>
      </v-switch>

      <v-divider />
    </v-col>
  </v-row>

  <v-row>
    <v-col md="10" lg="8">
      <div class="d-flex align-center">
        <v-label>{{ t("SetBase.ui.dataTable") }}</v-label>
      </div>

      <v-switch
        v-model="configStore.saveTableBehavior"
        color="success"
        hide-details
        :label="t('SetBase.ui.saveTableBehavior')"
      />

      <v-switch
        v-model="configStore.enableTableMultiSort"
        color="success"
        hide-details
        :label="t('SetBase.ui.enableTableMultiSort')"
      >
        <template #append>
          <v-tooltip max-width="400" location="bottom">
            <template v-slot:activator="{ props }">
              <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
            </template>
            {{ t("SetBase.ui.tableMultiSortNote") }}
          </v-tooltip>
        </template>
      </v-switch>

      <v-select
        v-model="configStore.tableActionColumnPosition"
        :items="tableActionColumnPositionItems"
        :label="t('SetBase.ui.tableActionColumnPosition')"
      />

      <v-switch
        v-model="configStore.tableActionColumnFixed"
        color="success"
        hide-details
        :label="t('SetBase.ui.tableActionColumnFixed')"
      >
        <template #append>
          <v-tooltip max-width="400" location="bottom">
            <template v-slot:activator="{ props }">
              <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
            </template>
            {{ t("SetBase.ui.tableActionColumnFixedNote") }}
          </v-tooltip>
        </template>
      </v-switch>

      <v-switch
        v-model="configStore.tableColumnFit"
        color="success"
        hide-details
        :label="t('SetBase.ui.tableColumnFit')"
      >
        <template #append>
          <v-tooltip max-width="400" location="bottom">
            <template v-slot:activator="{ props }">
              <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
            </template>
            {{ t("SetBase.ui.tableColumnFitNote") }}
          </v-tooltip>
        </template>
      </v-switch>

      <v-divider />
    </v-col>
  </v-row>

  <v-row>
    <v-col md="10" lg="8">
      <div class="d-flex align-center">
        <v-label>{{ t("SetBase.ui.contentScript") }}</v-label>
        <v-spacer />
        <v-switch
          v-model="configStore.contentScript.enabled"
          color="success"
          hide-details
          :label="t('common.enable')"
        />
      </div>

      <template v-if="configStore.contentScript.enabled">
        <v-alert type="warning" variant="tonal"> {{ t("SetBase.ui.contentScriptWarning") }} </v-alert>

        <v-row density="compact">
          <v-col cols="12" md="2" class="d-flex align-center justify-center">
            <v-label>{{ t("SetBase.ui.basicSettings") }}</v-label>
          </v-col>
          <v-col>
            <v-switch
              v-model="configStore.contentScript.allowExceptionSites"
              color="success"
              hide-details
              :label="t('SetBase.ui.allowExceptionSites')"
            />

            <v-switch
              v-model="configStore.contentScript.enabledAtSocialSite"
              color="success"
              hide-details
              :label="t('SetBase.ui.enableOnSocialSite')"
            />

            <v-select
              v-if="configStore.contentScript.enabledAtSocialSite"
              v-model="configStore.contentScript.disabledSocialSites"
              chips
              closable-chips
              density="compact"
              hide-details
              :items="socialSiteItems"
              :label="t('SetBase.ui.disabledSocialSites')"
              multiple
            />

            <v-divider />
          </v-col>
        </v-row>

        <v-row density="compact">
          <v-col cols="12" md="2" class="d-flex align-center justify-center">
            <v-label>{{ t("SetBase.ui.sidebarStyle") }}</v-label>
          </v-col>
          <v-col>
            <v-switch
              v-model="configStore.contentScript.applyTheme"
              color="success"
              hide-details
              :label="`${t('SetBase.ui.respondDisplayMode')}` + t('SetBase.ui.displayMode.index')"
            />

            <v-switch
              v-model="configStore.contentScript.defaultOpenSpeedDial"
              color="success"
              hide-details
              :label="t('SetBase.ui.expandByDefault')"
            />
            <v-switch
              v-model="configStore.contentScript.stackedButtons"
              color="success"
              hide-details
              :label="t('SetBase.ui.useLargeIcon')"
            />
            <v-switch
              v-model="configStore.contentScript.fadeEnterStyle"
              color="success"
              hide-details
              :label="t('SetBase.ui.enableFadeEffect')"
            />

            <v-row density="compact" align="center" class="mt-1">
              <v-col cols="12" sm="8" class="py-1">
                <v-select
                  v-model="configStore.contentScript.initPosition"
                  :items="contentScriptInitPositionItems"
                  :label="t('SetBase.ui.initPosition')"
                  density="compact"
                  hide-details
                />
              </v-col>
              <v-col cols="12" sm="auto" class="py-1">
                <v-tooltip location="bottom" max-width="400">
                  <template #activator="{ props }">
                    <v-btn
                      v-bind="props"
                      color="warning"
                      variant="tonal"
                      prepend-icon="mdi-restore"
                      :loading="isResettingContentScriptPosition"
                      @click="resetContentScriptPosition"
                    >
                      {{ t("SetBase.ui.resetPosition") }}
                    </v-btn>
                  </template>
                  {{ t("SetBase.ui.resetPositionNote") }}
                </v-tooltip>
              </v-col>
            </v-row>

            <v-divider />
          </v-col>
        </v-row>

        <v-row density="compact">
          <v-col cols="12" md="2" class="d-flex align-center justify-center">
            <v-label>{{ t("SetBase.ui.sidebarFunctions") }}</v-label>
          </v-col>
          <v-col>
            <v-switch
              v-model="configStore.contentScript.doubleConfirmAction"
              color="success"
              hide-details
              :label="t('SetBase.ui.confirmTwoStep')"
            />

            <v-switch
              v-model="configStore.contentScript.dragLinkOnSpeedDial"
              color="success"
              hide-details
              :label="t('SetBase.ui.allowDragLink')"
            >
              <template #append>
                <v-tooltip max-width="400" location="bottom">
                  <template v-slot:activator="{ props }">
                    <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
                  </template>
                  {{ t("SetBase.ui.dragNote") }}
                </v-tooltip>
              </template>
            </v-switch>

            <v-select
              v-model="configStore.contentScript.socialSiteSearchBy"
              :disabled="!configStore.contentScript.enabledAtSocialSite"
              :items="['id', 'title', 'imdb', 'chosen']"
              :item-title="(item) => t('SetBase.ui.socialSiteSearchBy.' + item)"
              :item-value="(item) => item"
              :label="t('SetBase.ui.socialSiteSearchLabel')"
            />
          </v-col>
        </v-row>
      </template>

      <v-divider />
    </v-col>
  </v-row>

  <v-row>
    <v-col md="10" lg="8">
      <div class="d-flex align-center">
        <v-label>{{ t("SetBase.ui.contextMenu") }}</v-label>
        <v-spacer />
        <v-switch v-model="configStore.contextMenus.enabled" color="success" hide-details :label="t('common.enable')" />
      </div>

      <template v-if="configStore.contextMenus.enabled">
        <v-switch
          v-model="configStore.contextMenus.allowSelectionTextSearch"
          color="success"
          hide-details
          :label="t('SetBase.ui.contextMenuTextSearch')"
        />

        <v-switch
          v-model="configStore.contextMenus.allowSocialLinkSearch"
          color="success"
          hide-details
          :label="t('SetBase.ui.contextMenuSocialSearch')"
        />

        <v-switch
          v-model="configStore.contextMenus.allowLinkDownloadPush"
          :disabled="metadataStore.getEnabledDownloaders.length === 0"
          color="success"
          hide-details
          :label="t('SetBase.ui.contextMenuLinkPush')"
        />
      </template>
    </v-col>
  </v-row>
</template>

<style scoped lang="scss"></style>

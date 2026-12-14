<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { isEmpty } from "es-toolkit/compat";

import { useConfigStore } from "@/options/stores/config.ts";
import { useMetadataStore } from "@/options/stores/metadata.ts";

const { t } = useI18n();
const configStore = useConfigStore();
const metadataStore = useMetadataStore();

async function clearLastFilter(v: boolean) {
  if (!v) {
    await metadataStore.setLastSearchFilter("");
  }
}

const hiddenTagNamesText = computed({
  get: () => configStore.searchEntifyControl.hiddenTagNames.join("\n"),
  set: (val: string) => {
    configStore.searchEntifyControl.hiddenTagNames = val
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  },
});

const promotionDisplayOptions = computed(() => [
  { title: t("SetBase.searchEntity.promotionDisplayOptions.none"), value: "none" },
  { title: t("SetBase.searchEntity.promotionDisplayOptions.tags"), value: "tags" },
  { title: t("SetBase.searchEntity.promotionDisplayOptions.factor"), value: "factor" },
  { title: t("SetBase.searchEntity.promotionDisplayOptions.both"), value: "both" },
]);

const titleDisplayModeOptions = computed(() => [
  { title: t("SetBase.searchEntity.titleDisplayModeOptions.end"), value: "end" },
  { title: t("SetBase.searchEntity.titleDisplayModeOptions.middle"), value: "middle" },
  { title: t("SetBase.searchEntity.titleDisplayModeOptions.scroll"), value: "scroll" },
]);
</script>

<template>
  <v-row>
    <v-col md="10" lg="8">
      <v-label>{{ t("SetBase.searchEntity.siteSearchConfig") }}</v-label>
      <v-number-input
        v-model="configStore.searchEntity.queueConcurrency"
        :label="t('SetBase.searchEntity.siteQueueConcurrency')"
        :max="25"
        :min="1"
        controlVariant="default"
        hide-details
      />

      <v-row density="compact">
        <v-col cols="12" md="2" class="d-flex align-center justify-center">
          <v-label>{{ t("SetBase.searchEntity.searchPlanLabel") }}</v-label>
        </v-col>
        <v-col>
          <v-switch
            v-model="configStore.searchEntity.allowSingleSiteSearch"
            :disabled="isEmpty(metadataStore.sites)"
            :label="t('SetBase.searchEntity.allowSingleSiteSearch')"
            color="success"
            hide-details
          />

          <v-switch
            v-model="configStore.searchEntity.treatTTQueryAsImdbSearch"
            :label="t('SetBase.searchEntity.treatTTQueryAsImdbSearch')"
            color="success"
            hide-details
          >
            <template #append>
              <v-tooltip location="bottom" max-width="400">
                <template v-slot:activator="{ props }">
                  <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
                </template>
                {{ t("SetBase.searchEntity.imdbTip") }}
              </v-tooltip>
            </template>
          </v-switch>

          <v-switch
            v-model="configStore.searchEntity.showHotRecommendations"
            :label="t('SetBase.searchEntity.showHotRecommendations')"
            color="success"
            hide-details
          />

          <v-switch
            v-model="configStore.searchEntity.reuseSearchTab"
            :label="t('SetBase.searchEntity.reuseSearchTab')"
            color="success"
            hide-details
          >
            <template #append>
              <v-tooltip location="bottom" max-width="400">
                <template v-slot:activator="{ props }">
                  <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
                </template>
                {{ t("SetBase.searchEntity.reuseSearchTabMessage") }}
              </v-tooltip>
            </template>
          </v-switch>

          <v-divider />
        </v-col>
      </v-row>

      <v-row density="compact">
        <v-col cols="12" md="2" class="d-flex align-center justify-center">
          <v-label>{{ t("SetBase.searchEntity.filterLabel") }}</v-label>
        </v-col>
        <v-col>
          <v-switch
            v-model="configStore.searchEntity.saveLastFilter"
            :label="t('SetBase.searchEntity.saveLastSearchFilter')"
            color="success"
            hide-details
            @update:model-value="(v) => clearLastFilter(v as boolean)"
          >
            <template #append>
              <v-tooltip location="bottom" max-width="400">
                <template v-slot:activator="{ props }">
                  <v-icon color="info" icon="mdi-help-circle" v-bind="props" />
                </template>
                {{ t("SetBase.searchEntity.saveLastSearchFilterMessage") }}
              </v-tooltip>
            </template>
          </v-switch>

          <v-switch
            v-model="configStore.searchEntity.forceImdbIdMatchFilter"
            :label="t('SetBase.searchEntity.forceImdbIdMatchFilter')"
            color="success"
            hide-details
          />

          <v-switch
            v-model="configStore.searchEntity.quickSiteFilter"
            :label="t('SetBase.searchEntity.quickSiteFilter')"
            color="success"
            hide-details
          />

          <v-divider />
        </v-col>
      </v-row>

      <v-row density="compact">
        <v-col cols="12" md="2" class="d-flex align-center justify-center">
          <v-label>{{ t("SetBase.searchEntity.displayLabel") }}</v-label>
        </v-col>
        <v-col>
          <v-select
            v-model="configStore.searchEntifyControl.titleDisplayMode"
            :items="titleDisplayModeOptions"
            :label="t('SetBase.searchEntity.titleDisplayMode')"
            :messages="t('SetBase.searchEntity.titleDisplayModeMessage')"
            class="mb-2"
            density="compact"
          />

          <v-divider />
        </v-col>
      </v-row>

      <v-row density="compact">
        <v-col cols="12" md="2" class="d-flex align-center justify-center">
          <v-label>{{ t("SetBase.searchEntity.tagLabel") }}</v-label>
        </v-col>
        <v-col>
          <v-select
            v-model="configStore.searchEntifyControl.promotionDisplay"
            :items="promotionDisplayOptions"
            :label="t('SetBase.searchEntity.promotionDisplay')"
            :messages="t('SetBase.searchEntity.promotionDisplayMessage')"
            class="mb-2"
            density="compact"
          />

          <v-switch
            v-model="configStore.searchEntity.autoDetectOfficialGroupFromTitle"
            :label="t('SetBase.searchEntity.autoDetectOfficialGroupFromTitle')"
            color="success"
            hide-details
          />

          <v-number-input
            v-model="configStore.searchEntifyControl.maxTagCountBeforeGroup"
            :label="t('SetBase.searchEntity.maxTagCountBeforeGroup')"
            :min="0"
            :max="50"
            controlVariant="default"
            hide-details
          />

          <v-textarea
            v-model="hiddenTagNamesText"
            :label="t('SetBase.searchEntity.hiddenTagNames')"
            :messages="t('SetBase.searchEntity.hiddenTagNamesMessage')"
            class="mt-2"
            auto-grow
            clearable
            rows="5"
          />
        </v-col>
      </v-row>
    </v-col>
  </v-row>

  <v-row>
    <v-col md="10" lg="8">
      <v-label>{{ t("SetBase.searchEntity.mediaServerSearchConfig") }}</v-label>
      <v-number-input
        v-model="configStore.mediaServerEntity.queueConcurrency"
        :label="t('SetBase.searchEntity.mediaQueueConcurrency')"
        :max="25"
        :min="1"
        controlVariant="default"
      />
      <v-number-input
        v-model="configStore.mediaServerEntity.searchLimit"
        :label="t('SetBase.searchEntity.mediaSearchLimit')"
        :max="500"
        :messages="t('SetBase.searchEntity.mediaSearchLimitMessage')"
        :min="1"
        :step="configStore.mediaServerEntity.searchLimit >= 100 ? 10 : 1"
        controlVariant="default"
      />
      <v-switch
        v-model="configStore.mediaServerEntity.autoSearchWhenMount"
        :label="t('SetBase.searchEntity.autoLoadInitialMediaWall')"
        color="success"
        hide-details
      />
      <v-switch
        v-model="configStore.mediaServerEntity.autoSearchMoreWhenScroll"
        :label="t('SetBase.searchEntity.autoLoadMoreMediaOnScroll')"
        color="success"
        hide-details
      />
    </v-col>
  </v-row>
</template>

<style scoped lang="scss"></style>

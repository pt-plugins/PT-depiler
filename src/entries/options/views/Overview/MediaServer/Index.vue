<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";

import { mediaServerChildren } from "@/options/plugins/router.ts";

const { t } = useI18n();
const router = useRouter();
const route = useRoute();

/** 与 Settings/SetBase 同一套写法：路由表里的每个子窗口 = 一个 tab */
const mediaServerTabs = mediaServerChildren.map((x) => ({
  key: x.alias ?? x.path,
  route: x.name,
  icon: x.meta!.icon,
}));

const activeTab = computed({
  get() {
    return route.name;
  },
  set(newRouteName) {
    router.push({ name: newRouteName });
  },
});
</script>

<template>
  <v-card>
    <v-tabs v-model="activeTab" align-tabs="center" bg-color="primary" show-arrows stacked>
      <v-tab v-for="tab in mediaServerTabs" :key="tab.key as string" :value="tab.route">
        <v-icon :icon="tab.icon as string" />
        {{ t(`MediaServer.tab.${tab.key}`) }}
      </v-tab>
    </v-tabs>
    <v-window v-model="activeTab">
      <v-card>
        <v-card-text>
          <router-view />
        </v-card-text>
      </v-card>
    </v-window>
  </v-card>
</template>

<style scoped lang="scss"></style>

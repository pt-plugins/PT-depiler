import { nanoid } from "nanoid";
import { defineStore } from "pinia";
import { isEmpty, set } from "es-toolkit/compat";
import {
  getHostFromUrl,
  getDefinedSiteMetadata,
  isIndexedMetadataField,
  normalizeTorrentPromotion,
  type ISearchCategories,
  type ISearchEntryRequestConfig,
  type ISiteMetadata,
  type ISiteUserConfig,
  type TSiteHost,
  type TSiteID,
} from "@ptd/site";
// 轻量索引单独 import：它约 106 KB，不能挂在 `@ptd/site` 的 barrel 上被所有消费方带上
import { siteMetadataIndex } from "@ptd/site/metadataIndex";

import {
  IBackupServerMetadata,
  IDownloaderMetadata,
  IMediaServerMetadata,
  IMetadataPiniaStorageSchema,
  ISearchData,
  ISearchSolution,
  TDownloaderKey,
  TMediaServerKey,
  TSearchSnapshotKey,
  TSolutionKey,
  ISearchSolutionMetadata,
} from "@/shared/types.ts";
import { sendMessage } from "@/messages.ts";
// oxlint-disable-next-line import/no-cycle — Pinia 跨 store getter 是官方推荐用法，实际访问发生在调用期，静态成环但运行时安全
import { useConfigStore } from "@/options/stores/config.ts";
import { useRuntimeStore } from "@/options/stores/runtime.ts";

type TSimplePatchFieldKey = keyof Pick<
  IMetadataPiniaStorageSchema,
  "sites" | "solutions" | "snapshots" | "downloaders" | "mediaServers" | "backupServers"
>;

/**
 * 规范化筛选词：去掉 `site:` 关键字。
 * 站点筛选项随每次搜索重建（doSearch 也会主动清掉），不适合随「上一次的筛选词」或地址栏保存。
 * setLastSearchFilter 与地址栏 filters 的写回共用这一处规则。
 */
export function sanitizeSearchFilter(filter?: string | null): string {
  return (filter ?? "").replace(/\s*site:\S+/g, "").trim();
}

export const useMetadataStore = defineStore("metadata", {
  persistWebExt: true,
  state: (): IMetadataPiniaStorageSchema => ({
    sites: {},
    solutions: {},
    snapshots: {},
    downloaders: {},
    mediaServers: {},
    backupServers: {},

    defaultSolutionId: "default",
    defaultDownloader: {},

    lastSearchFilter: "",
    lastUserInfo: {},
    lastDownloader: {},
    lastKeepUpload: {},
    lastUserInfoAutoFlushAt: 0,

    siteHostMap: {},
    siteNameMap: {},
  }),

  getters: {
    getAddedSiteIds(state) {
      return Object.keys(state.sites);
    },

    getAddedSites(state) {
      return Object.entries(state.sites).map(([siteId, metadata]) => {
        return { ...metadata, id: siteId };
      });
    },

    getSortedAddedSites(_state): Array<ISiteUserConfig & { id: string }> {
      // getAddedSites 是缓存的 getter 结果，用 toSorted 避免原地重排污染其顺序
      return this.getAddedSites.toSorted((a, b) => {
        return (b.sortIndex ?? 0) - (a.sortIndex ?? 0);
      });
    },

    getSitesGroupData(state) {
      const sitesGroupData: Record<string, TSiteID[]> = {};
      for (const siteId in state.sites) {
        const site = state.sites[siteId];
        if (site.groups) {
          for (const group of site.groups) {
            sitesGroupData[group] ??= [];
            sitesGroupData[group].push(siteId);
          }
        }
      }
      return sitesGroupData;
    },

    getSiteMetadata(_state) {
      return async (siteId: TSiteID): Promise<ISiteMetadata> => {
        return await getDefinedSiteMetadata(siteId);
      };
    },

    getSiteUserConfig(state) {
      return async (siteId: TSiteID, flush: boolean = false): Promise<ISiteUserConfig> => {
        const siteUserConfig = state.sites[siteId] ?? {};
        if (flush || isEmpty(siteUserConfig)) {
          return await sendMessage("getSiteUserConfig", { siteId, flush });
        }
        return siteUserConfig;
      };
    },

    getSiteMergedMetadata(_state) {
      return async <T extends keyof ISiteMetadata>(
        siteId: TSiteID,
        field: T,
        defaultValue?: ISiteMetadata[T],
      ): Promise<ISiteMetadata[T]> => {
        const siteConfig = await this.getSiteUserConfig(siteId);
        if (siteConfig.merge?.[field]) {
          return siteConfig.merge[field];
        }

        // 固定属性（name/urls/isDead/tags…）走构建期轻量索引，不再解析完整站点定义
        const indexEntry = siteMetadataIndex[siteId];
        if (indexEntry && isIndexedMetadataField(field)) {
          return (indexEntry[field] ?? defaultValue) as ISiteMetadata[T];
        }

        const siteMetadata = await this.getSiteMetadata(siteId);
        return siteMetadata[field] ?? (defaultValue as ISiteMetadata[T]);
      };
    },

    getSiteName(_state) {
      return async (siteId: TSiteID): Promise<string> => {
        return await this.getSiteMergedMetadata(siteId, "name", siteId);
      };
    },

    getSiteUrl(_state) {
      return async (siteId: TSiteID): Promise<string> => {
        const siteConfig = await this.getSiteUserConfig(siteId);
        if (siteConfig.url) {
          return siteConfig.url;
        }
        return siteMetadataIndex[siteId]?.urls?.[0] ?? "#";
      };
    },

    getSiteCategory(_state) {
      return async (siteId: TSiteID, categoryKey?: string): Promise<ISearchCategories | ISearchCategories[]> => {
        const siteMetadataCategory = await this.getSiteMergedMetadata(siteId, "category", []);
        if (categoryKey) {
          return siteMetadataCategory?.find((x) => x.key === categoryKey) as ISearchCategories;
        }
        return siteMetadataCategory as ISearchCategories[];
      };
    },

    getSiteCategoryName(_state) {
      return async (siteId: TSiteID, categoryKey: string): Promise<string> => {
        const siteMetadataCategory = (await this.getSiteCategory(siteId, categoryKey)) as ISearchCategories;
        return siteMetadataCategory?.name ?? categoryKey;
      };
    },

    getSiteCategoryOptionName(_state) {
      return async (
        siteId: TSiteID,
        categoryKey: string,
        optionKey: string | number | (string | number)[],
      ): Promise<string> => {
        const siteMetadataCategory = (await this.getSiteCategory(siteId, categoryKey)) as ISearchCategories;
        const options = siteMetadataCategory?.options ?? [];
        if (Array.isArray(optionKey)) {
          return optionKey.map((v) => options.find((o) => o.value === v)?.name ?? v).join(", ");
        } else {
          return options.find((o) => o.value === optionKey)?.name ?? (optionKey as string);
        }
      };
    },

    getSearchSolutionIds(state) {
      return Object.keys(state.solutions);
    },

    getSearchSolutions(state) {
      return Object.values(state.solutions);
    },

    getSiteDefaultSearchSolution(state) {
      // 如果站点 isDead 或者 isOffline 则不返回搜索方案（ undefined ），调用该方法的地方需要额外判断
      return async (siteId: TSiteID): Promise<Record<string, ISearchEntryRequestConfig> | undefined> => {
        const siteUserConfig = state.sites[siteId];
        const indexEntry = siteMetadataIndex[siteId];

        // 站点已被删除/取消添加（搜索方案里仍残留该 siteId）时同样跳过
        if (!siteUserConfig || siteUserConfig.isOffline || indexEntry?.isDead) {
          return;
        }

        // searchEntry 的每个入口可能带着自己的搜索参数（含函数），进不了索引，所以只有
        // 「索引里声明该站点有 searchEntry」时才去解析完整定义；其余站点（341/363）默认就是
        // `{ default: {} }`，可以直接给出来。索引里没有的站点（站点定义已被删除）保持原样走
        // 完整定义，以便仍然按老行为报错。
        let searchEntries: Record<string, ISearchEntryRequestConfig>;
        if (!indexEntry || indexEntry.searchEntries) {
          const siteMetadata = await this.getSiteMetadata(siteId);
          searchEntries = siteMetadata.searchEntry ?? { default: {} };
        } else {
          searchEntries = { default: {} };
        }

        for (const [key, value] of Object.entries(siteUserConfig?.merge?.searchEntry ?? {})) {
          if (searchEntries[key] && typeof value.enabled === "boolean") {
            /**
             * 由于我们需要通过 sendMessage 向 offscreen 发送搜索方案，然而 sendMessage 不支持 Function 等复杂类型，
             * 所以我们这里只传递 id, name, enabled，其他的搜索方案的内容在 站点实例里面组合
             */
            searchEntries[key] = { id: key, name: searchEntries[key].name, enabled: value.enabled };
          }
        }
        return searchEntries;
      };
    },

    getSearchSolution(state) {
      return async (
        solutionId: TSolutionKey | `site:${string}` | "default" | "all",
      ): Promise<ISearchSolutionMetadata> => {
        // 首先判断是否是约定的 "all"  "default"  "site:xxx,xxx" 站点搜索方案
        if (
          // 全部站点
          solutionId === "all" ||
          (solutionId === "default" && state.defaultSolutionId === "default") ||
          // 特定站点
          solutionId.startsWith("site:")
        ) {
          const solutions: ISearchSolution[] = [];

          let addedSiteIds = Object.keys(state.sites);
          if (solutionId.startsWith("site:")) {
            addedSiteIds = solutionId
              .slice(5) //  /^site:/
              .split(",")
              .map((id) => id.trim());
          }

          for (const siteId of addedSiteIds) {
            const searchEntries = await this.getSiteDefaultSearchSolution(siteId);
            if (searchEntries) {
              solutions.push({ id: "default", siteId, searchEntries });
            }
          }

          return {
            name: "all",
            id: solutionId.startsWith("site:") ? (solutionId as `site:${string}`) : "all",
            sort: 0,
            enabled: true,
            isDefault: true,
            createdAt: 0,
            solutions,
          };
        } else if (solutionId === "default") {
          // 如果 solutionId 是 "default"，则使用默认的搜索方案 ID
          solutionId = state.defaultSolutionId;
        }

        // 对于已经存在的搜索方案，其中如果有 id === "default" 的特殊情况，将其动态解开
        let solution = state.solutions[solutionId] as ISearchSolutionMetadata;
        let solutionItems = [];
        for (const solutionItem of solution.solutions) {
          // 旧方案可能仍引用已删除/取消添加的站点，展开时跳过，避免后续读取不到用户配置
          if (!state.sites[solutionItem.siteId]) {
            continue;
          }
          if (solutionItem.id === "default") {
            const searchEntries = await this.getSiteDefaultSearchSolution(solutionItem.siteId);
            if (searchEntries) {
              solutionItem.searchEntries = searchEntries;
              solutionItems.push(solutionItem);
            }
          } else {
            solutionItems.push(solutionItem);
          }
        }

        solution.solutions = solutionItems;
        return solution;
      };
    },

    getSearchSolutionName(state) {
      return (solutionId: TSolutionKey): string => {
        if (solutionId === "all") {
          return "全站"; // FIXME i18n
        }

        return state.solutions[solutionId]?.name ?? solutionId;
      };
    },

    getSearchSnapshotList(state) {
      return Object.values(state.snapshots);
    },

    /**
     * 读取搜索快照数据。优惠信息在离开存储层时即归一（factor 与 tag 双写），
     * 使快照与实时搜索结果口径一致，视图层不再需要「加载后再修正」。
     *
     * 归一发生在返回的普通对象上、进入 Pinia store 之前：runtime store 用 sessionStorage
     * 持久化且每次 mutation 都会触发整份 state 的序列化，逐条改种子会引发 N 次全量写入
     * （devtools 里表现为单次 135s 的 RunTask + 大量 setItem）。
     * 实时搜索结果在 offscreen（getSiteSearchResult）阶段已经归一过了，无需重复计算。
     */
    getSearchSnapshotData(state) {
      return async (id: TSearchSnapshotKey): Promise<ISearchData | undefined> => {
        const snapshotInfo = state.snapshots[id];
        if (!snapshotInfo?.id) {
          const runtimeStorage = useRuntimeStore();
          runtimeStorage.showSnackbar("未找到该搜索快照...", { color: "error" });
          return;
        }

        const data = await sendMessage("getSearchResultSnapshotData", id);
        data?.searchResult?.forEach((item) => normalizeTorrentPromotion(item));
        return data;
      };
    },

    getDownloaderIds(state) {
      return Object.keys(state.downloaders);
    },

    getDownloaders(state) {
      return Object.values(state.downloaders);
    },

    getEnabledDownloaders(state) {
      return Object.values(state.downloaders).filter((downloader) => downloader.enabled);
    },

    getSortedEnabledDownloaders(_state): Array<IDownloaderMetadata> {
      return this.getEnabledDownloaders.sort((a, b) => {
        return (b.sortIndex ?? 0) - (a.sortIndex ?? 0);
      });
    },

    getEnabledDownloadersBySite(_state) {
      return (siteId: string): IDownloaderMetadata[] => {
        const configStore = useConfigStore();
        if (!configStore.download.allowDownloaderFilterForSite) {
          return this.getEnabledDownloaders;
        }
        return this.getEnabledDownloaders.filter((d) => !d.excludedSites?.includes(siteId));
      };
    },

    getSortedEnabledDownloadersBySite(_state) {
      return (siteId: string): IDownloaderMetadata[] => {
        return [...this.getEnabledDownloadersBySite(siteId)].sort((a, b) => {
          return (b.sortIndex ?? 0) - (a.sortIndex ?? 0);
        });
      };
    },

    getMediaServerIds(state) {
      return Object.keys(state.mediaServers);
    },

    getMediaServers(state) {
      return Object.values(state.mediaServers);
    },

    getEnabledMediaServers(state) {
      return Object.values(state.mediaServers).filter((mediaServer) => mediaServer.enabled);
    },

    getSortedEnabledMediaServers(_state): Array<IMediaServerMetadata> {
      // 与站点 / 下载器同口径：数值越大越靠前，未设置时按 100 计
      return this.getEnabledMediaServers.toSorted((a, b) => (b.sortIndex ?? 100) - (a.sortIndex ?? 100));
    },

    getBackupServerIds(state) {
      return Object.keys(state.backupServers);
    },

    getBackupServers(state) {
      return Object.values(state.backupServers);
    },
  },
  actions: {
    async simplePatch<
      Field extends TSimplePatchFieldKey,
      Id extends keyof IMetadataPiniaStorageSchema[Field],
      Key extends keyof IMetadataPiniaStorageSchema[Field][Id],
      Value extends IMetadataPiniaStorageSchema[Field][Id][Key],
    >(schemaKey: Field, id: Id, key: Key | string, value: Value | any) {
      set(this[schemaKey][id], key, value);
      await this.$save();
    },

    async addSite(siteId: TSiteID, siteConfig: ISiteUserConfig, options?: { reBuildMap?: boolean }) {
      const { reBuildMap = true } = options ?? {};

      delete siteConfig.valid;
      this.sites[siteId] = siteConfig;

      if (reBuildMap) {
        await this.buildSiteMapCache(false);
      }

      await this.$save();
    },

    async removeSite(siteId: TSiteID, options?: { reBuildMap?: boolean }) {
      const { reBuildMap = true } = options ?? {};

      delete this.sites[siteId];

      if (reBuildMap) {
        await this.buildSiteMapCache(false);
      }

      await this.$save();
    },

    /**
     * 调整站点的优先级（sortIndex），把站点移动到站点列表中的指定位置
     *
     * `position` 都是相对「按优先级降序排列的列表」而言的：`up` / `down` 为与相邻站点交换位置（移动一位），
     * `top` / `bottom` 为移动到列表最前 / 最后（其它站点的相对顺序不变）。
     *
     * 站点优先级允许重复（添加站点时默认均为 100），而直接交换两个相同的优先级不会有任何变化，
     * 所以当站点列表中存在重复（或缺失）的优先级时，会先按当前顺序把所有站点的优先级重新分配为
     * 互不相同的值（自上而下依次为 N, N-1, ..., 1），以保证一次操作只移动一位、不会因优先级冲突而跳动。
     *
     * @returns 是否重新分配了站点优先级
     */
    async moveSiteSortIndex(siteId: TSiteID, position: "up" | "down" | "top" | "bottom"): Promise<boolean> {
      const orderedSiteIds = this.getSortedAddedSites.map((x) => x.id); // 按优先级降序排列的站点 id，与表格中的展示顺序一致
      const currentIndex = orderedSiteIds.indexOf(siteId);
      const targetIndex =
        position === "top"
          ? 0
          : position === "bottom"
            ? orderedSiteIds.length - 1
            : currentIndex + (position === "up" ? -1 : 1);
      if (
        currentIndex === -1 ||
        targetIndex === currentIndex ||
        targetIndex < 0 ||
        targetIndex >= orderedSiteIds.length
      ) {
        return false; // 站点不存在，或站点已经处于目标位置
      }

      const targetSiteId = orderedSiteIds[targetIndex];
      orderedSiteIds.splice(currentIndex, 1);
      orderedSiteIds.splice(targetIndex, 0, siteId); // 取出后再插入：此时 targetIndex 正好是目标站点的「外侧」

      const sortIndexList = orderedSiteIds.map((id) => this.sites[id].sortIndex);
      const isRedistributed = sortIndexList.includes(undefined) || new Set(sortIndexList).size < sortIndexList.length;
      if (isRedistributed) {
        // 重新分配互不相同的优先级，站点的相对顺序保持不变
        orderedSiteIds.forEach((id, index) => (this.sites[id].sortIndex = orderedSiteIds.length - index));
      } else if (position === "up" || position === "down") {
        // 优先级互不相同：直接交换两者的优先级数值
        const currentSortIndex = this.sites[siteId].sortIndex;
        this.sites[siteId].sortIndex = this.sites[targetSiteId].sortIndex;
        this.sites[targetSiteId].sortIndex = currentSortIndex;
      } else {
        // 优先级互不相同时无需重排：给站点一个边界外的优先级即可移到最前/最后，其它站点的数值保持不变
        const sortIndexes = sortIndexList as number[];
        this.sites[siteId].sortIndex = position === "top" ? Math.max(...sortIndexes) + 1 : Math.min(...sortIndexes) - 1;
      }

      await this.$save();
      return isRedistributed;
    },

    /**
     * 在添加、编辑站点时调用，重新生成 host 对站点的映射，
     * 便于 content-script 等其他地方通过 (await extStorage.getItem('metadata')).siteHostMap[host] 获取站点 ID
     */
    async buildSiteHostMap() {
      const siteHostMap: Record<TSiteHost, TSiteID> = {};
      for (const siteId in this.sites) {
        const site = this.sites[siteId];
        if (site.url) {
          siteHostMap[getHostFromUrl(site.url)] = siteId;
        }
        const urls = await this.getSiteMergedMetadata(siteId, "urls", []);
        if (urls.length > 0) {
          for (const url of urls) {
            siteHostMap[getHostFromUrl(url)] = siteId;
          }
        }
        const legacyUrls = (await this.getSiteMergedMetadata(siteId, "legacyUrls", []))!;
        if (legacyUrls.length > 0) {
          for (const url of legacyUrls) {
            siteHostMap[getHostFromUrl(url)] = siteId;
          }
        }
        // trackerUrls 用于根据种子内的 tracker 地址反查站点（见 MyClient 页面）
        const trackerUrls = (await this.getSiteMergedMetadata(siteId, "trackerUrls", []))!;
        if (trackerUrls.length > 0) {
          for (const url of trackerUrls) {
            siteHostMap[getHostFromUrl(url)] = siteId;
          }
        }
      }
      this.siteHostMap = siteHostMap;
    },

    async buildSiteNameMap() {
      const siteNameMap: Record<TSiteID, string> = {};
      for (const siteId in this.sites) {
        siteNameMap[siteId] = await this.getSiteName(siteId);
      }
      this.siteNameMap = siteNameMap;
    },

    async buildSiteMapCache(save: boolean = false) {
      await this.buildSiteNameMap();
      await this.buildSiteHostMap();

      if (save) {
        await this.$save();
      }
    },

    async addSearchSolution(solution: ISearchSolutionMetadata) {
      this.solutions[solution.id] = solution;
      await this.$save();
    },

    async removeSearchSolution(solutionId: TSolutionKey) {
      delete this.solutions[solutionId];

      if (this.defaultSolutionId === solutionId) {
        this.defaultSolutionId = "default";
      }

      await this.$save();
    },

    /**
     * 保存搜索快照。filter 为保存时结果页的筛选词（ #1480 ），随快照元信息一起保存，
     * 这样重新打开快照时可以恢复当时的视图；快照数据本身（结果集）仍由 sendMessage 落到 storage。
     */
    async saveSearchSnapshotData(name: string, filter?: string) {
      const runtimeStorage = useRuntimeStore();
      const searchSnapshotData = runtimeStorage.search;

      if (searchSnapshotData.isSearching) {
        runtimeStorage.showSnackbar("你不能创建一个正在搜索中的快照...", { color: "error" });
        return;
      }

      const snapshotId = nanoid();
      this.snapshots[snapshotId] = {
        id: snapshotId,
        name,
        createdAt: Date.now(),
        recordCount: searchSnapshotData.searchResult.length,
        filter: sanitizeSearchFilter(filter),
      };

      // 保存搜索快照数据
      await sendMessage("saveSearchResultSnapshotData", { snapshotId, data: searchSnapshotData });

      await this.$save();
    },

    /**
     * 编辑快照的名称与筛选词（ #1480 ）。filter 传入空串表示该快照明确不使用筛选词，
     * 不传则保持原值（旧快照的元信息里没有 filter 字段，仍走 lastSearchFilter 兜底）。
     */
    async editSearchSnapshotMetadata(id: TSearchSnapshotKey, data: { name: string; filter?: string }) {
      const snapshot = this.snapshots[id];
      if (!snapshot) return;

      snapshot.name = data.name;
      if (data.filter !== undefined) snapshot.filter = sanitizeSearchFilter(data.filter);
      await this.$save();
    },

    async removeSearchSnapshotData(id: TSearchSnapshotKey) {
      delete this.snapshots[id]; // 删除搜索快照元数据
      await sendMessage("removeSearchResultSnapshotData", id); // 删除搜索快照数据
      await this.$save();
    },

    async addDownloader(downloaderConfig: IDownloaderMetadata) {
      delete downloaderConfig.valid;
      this.downloaders[downloaderConfig.id] = downloaderConfig;
      await this.$save();
    },

    async removeDownloader(downloaderId: TDownloaderKey) {
      delete this.downloaders[downloaderId];
      await this.$save();
    },

    async setLastSearchFilter(filter: string) {
      this.lastSearchFilter = sanitizeSearchFilter(filter);
      await this.$save();
    },

    async setLastDownloader(downloader: IMetadataPiniaStorageSchema["lastDownloader"]) {
      this.lastDownloader = downloader;
      await this.$save();
    },

    async addMediaServer(mediaServerConfig: IMediaServerMetadata) {
      this.mediaServers[mediaServerConfig.id] = mediaServerConfig;
      await this.$save();
    },

    async removeMediaServer(mediaServerId: TMediaServerKey) {
      delete this.mediaServers[mediaServerId];
      await this.$save();
    },

    async addBackupServer(backupServerConfig: IBackupServerMetadata) {
      this.backupServers[backupServerConfig.id] = backupServerConfig;
      await this.$save();
    },

    async removeBackupServer(backupServerId: string) {
      delete this.backupServers[backupServerId];
      await this.$save();
    },
  },
});

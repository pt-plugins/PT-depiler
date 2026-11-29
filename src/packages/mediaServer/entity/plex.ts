import urlJoin from "url-join";
import { toMerged } from "es-toolkit";

import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from "axios";
import { EResultParseStatus } from "@ptd/site";
import {
  AbstractMediaServer,
  IMediaServerBaseConfig,
  IMediaServerItem,
  IMediaServerLibrary,
  IMediaServerMetadata,
  IMediaServerOverview,
  IMediaServerOverviewOptions,
  IMediaServerSearchOptions,
  IMediaServerSearchResult,
} from "../types";
import { createOverviewAccumulator, getResolutionLabel, normalizeLanguage } from "../utils.ts";

export const mediaServerMetaData: IMediaServerMetadata = {
  description: "Plex 是一款流行的媒体服务器软件，支持多种设备和平台，提供丰富的媒体管理和播放功能",
  warning: ["apikey 可通过在console面板中查看 localStorage 中的 myPlexAccessToken 值"],
  auth_field: ["apikey"],
} as const;

interface IPlexConfig extends IMediaServerBaseConfig {
  type: "plex";
  auth: {
    apikey: string;
  };
}

export const mediaServerConfig: IPlexConfig = {
  type: "plex",
  name: "Plex",
  address: "",
  auth: {
    apikey: "",
  },
  timeout: 5000,
};

interface IPlexJsonResponse<T = any> {
  MediaContainer: T;
  error?: string;
  code?: number;
  message?: string;
}

interface IPlexIdentityData {
  apiVersion: string;
  claimed: boolean;
  machineIdentifier: string;
  size: number;
  version: string;
}

interface IPlexSearchItem {
  addedAt: number;
  allowSync: boolean;
  type: "movie" | "show" | "season" | "episode";

  key: string;
  title: string;
  summary: string;
  thumb: string;

  librarySectionID: number;
  librarySectionTitle: string;
  librarySectionUUID: string;

  Genre: Array<{ tag: string }>;

  Media?: Array<{
    Part: Array<{
      container: string;
      duration: number;
      file: string;
      hasThumbnail: boolean;
      id: number;
      key: string;
      size: number;
      /** 媒体流明细（video / audio / subtitle） */
      Stream?: Array<{
        streamType: number; // 1=Video 2=Audio 3=Subtitle
        codec?: string;
        language?: string;
        languageCode?: string;
        displayTitle?: string;
        title?: string;
        channels?: number;
        audioChannelLayout?: string;
        width?: number;
        height?: number;
        bitrate?: number;
        frameRate?: string;
        profile?: string;
        /** 色彩转移特性：smpte2084=HDR10 / arib-std-b67=HLG */
        colorTrc?: string;
        /** 杜比视界 */
        doviPresent?: boolean;
        /** 外挂字幕会带 key */
        key?: string;
        selected?: boolean;
      }>;
    }>;
    aspectRatio: number;
    audioChannels: number;
    audioCodec: string;
    bitrate: number;
    container: string;
    duration: number;
    height: number;
    id: number;
    videoCodec: string;
    videoFrameRate: string;
    videoProfile: string;
    videoResolution: string;
    width: number;
  }>;

  audienceRating: number;
  duration: number;

  year: number;

  updatedAt: number;

  // —— 调研 A3–A6 / B7–B12 需要的字段 ——
  ratingKey?: string;
  /** 影评人评分（audienceRating 是观众评分） */
  rating?: number;
  /** 官方分级 */
  contentRating?: string;
  /** 制片公司 */
  studio?: string;
  tagline?: string;
  Label?: Array<{ tag: string }>;
  /** 外部标识：imdb://tt… / tmdb://… / tvdb://… */
  Guid?: Array<{ id: string }>;
  /** 最近观看时间（epoch 秒） */
  lastViewedAt?: number;
  /** 播放次数 */
  viewCount?: number;
  /** 已观看时长（毫秒） */
  viewOffset?: number;
  /** 集号 / 季号（剧集用） */
  index?: number;
  /** 剧集（show）维度字段：季/集条目上才有 */
  parentYear?: number;
  parentSummary?: string;
  parentThumb?: string;
  parentStudio?: string;
  /** 集数 / 已看集数（Plex 用 leaf 表示可播放的最小单元） */
  leafCount?: number;
  viewedLeafCount?: number;
  parentIndex?: number;
  /** 演职人员（详情接口才有） */
  Role?: Array<{ tag: string; role?: string; thumb?: string; tagKey?: string }>;
  Director?: Array<{ tag: string; thumb?: string; tagKey?: string }>;
}

interface IPlexRecentlyAddedItem extends Omit<IPlexSearchItem, "Media"> {
  parentTitle?: string; // 父标题，可能是系列名称
}

/** `/library/sections` 返回的一个媒体库（Plex 叫 library section） */
interface IPlexSection {
  key: string;
  title: string;
  /** movie / show / artist / photo … */
  type?: string;
  /** 库封面：相对路径（`/library/sections/1/composite/…`） */
  thumb?: string;
}

/**
 * Discover（Plex.tv 云端）观看列表条目。
 *
 * 注意：这份数据**不在 PMS 上**，是 `discover.provider.plex.tv` 返回的云端元数据，
 * 字段与 PMS 的 `Metadata` 相似但更少（没有 Media/MediaPart，thumb 是绝对地址）。
 */
interface IPlexWatchlistItem {
  ratingKey?: string;
  key?: string;
  guid?: string;
  /** movie / show … */
  type?: string;
  title?: string;
  originalTitle?: string;
  summary?: string;
  year?: number;
  thumb?: string;
  art?: string;
  duration?: number;
  audienceRating?: number;
  /** Plex 公共页（`https://watch.plex.tv/movie/…`） */
  publicPagesURL?: string;
  watchlistedAt?: number;
  Genre?: Array<{ tag: string }>;
}

interface IPlexSearchData<T = IPlexSearchItem> {
  Metadata: T[];
  identifier: string;
  mediaTagPrefix: string;
  offset?: number;
  size: number;
  totalSize?: number;
}

export default class Plex extends AbstractMediaServer<IPlexConfig> {
  /** Discover（Plex.tv 云端）基址：观看列表等账号维度的数据只能从这里取 */
  private static readonly DISCOVER_BASE = "https://discover.provider.plex.tv";

  /**
   * 服务器根地址。
   *
   * 用户常常直接把 Plex Web 的地址粘进来，可能是这几种形态：
   * `http://host:32400`、`http://host:32400/`、`http://host:32400/web`、
   * `http://host:32400/web/index.html`、以及带片段的 `http://host:32400/web/index.html#!/…`。
   * 这些都要归一到 `http://host:32400` —— 否则 API 会被拼成 `.../web/index.html/identity`。
   */
  private get serverRoot(): string {
    return this.config.address
      .trim()
      .replace(/\/web(?:\/index\.html)?(?:#.*)?$/i, "")
      .replace(/\/+$/, "");
  }

  get apiBaseUrl(): string {
    return this.serverRoot;
  }

  get webBaseUrl(): string {
    return `${this.serverRoot}/web/index.html`;
  }

  protected async request<T = any, D = any>(
    url: string,
    config: AxiosRequestConfig<D> = {},
  ): Promise<AxiosResponse<T, D>> {
    config.baseURL = this.apiBaseUrl;
    config.url = url;
    config.timeout ??= this.config.timeout; // 未额外传入 timeout 时，使用默认的 timeout
    config.method ??= "GET"; // 默认使用 GET 方法

    // 处理认证方式
    config.params ??= {};
    config.params["X-Plex-Token"] = this.config.auth.apikey;

    config.responseType = "json";
    return axios.request<T>(config);
  }

  private async getServerIdentity(): Promise<string | undefined> {
    const response = await this.request<IPlexJsonResponse<IPlexIdentityData>>("/identity");
    return response.data?.MediaContainer?.machineIdentifier;
  }

  public override async ping(): Promise<boolean> {
    // 注意：/identity 是 Plex 的**免鉴权**发现端点，token 填错也可能返回 machineIdentifier，
    // 会让「检查」假成功、随后搜索才 401。这里打一个需要鉴权的库列表接口。
    try {
      const response = await this.request<IPlexJsonResponse<{ Directory?: unknown[] }>>("/library/sections");
      return response.status === 200 && Array.isArray(response.data?.MediaContainer?.Directory);
    } catch {
      return false;
    }
  }

  /**
   * 把 Plex 的 Guid 列表解析成 providerIds。
   *
   * 只认 imdb / tmdb / tvdb（含老 agent 的 `com.plexapp.agents.imdb://tt…` 形式），
   * `plex://`、`local://`、`hama://` 这类非目标 provider 直接丢弃 —— 否则会污染
   * providerIds（例如出现一个 `plex` 键）并让站点跳转失效。
   */
  private parseProviderIds(guids?: Array<{ id: string }>): Record<string, string> | undefined {
    if (!guids?.length) return undefined;

    const patterns: Array<[string, RegExp]> = [
      ["imdb", /(?:^|\/|:)(?:com\.plexapp\.agents\.)?imdb:\/\/(tt\d+)/i],
      ["tmdb", /(?:themoviedb|tmdb):\/\/(\d+)/i],
      ["tvdb", /(?:thetvdb|tvdb):\/\/(\d+)/i],
    ];

    const providerIds: Record<string, string> = {};
    for (const guid of guids) {
      for (const [provider, pattern] of patterns) {
        const matched = guid.id?.match(pattern);
        if (matched && !providerIds[provider]) providerIds[provider] = matched[1];
      }
    }
    return Object.keys(providerIds).length > 0 ? providerIds : undefined;
  }

  /** 演职人员（只取详情接口返回的 Role / Director，限制条数避免 UI 过长） */
  private parsePeople(
    item: IPlexSearchItem,
  ): Array<{ name: string; role?: string; type?: string; imageUrl?: string; url?: string }> | undefined {
    const people = [
      ...(item.Role ?? []).map((person) => ({
        name: person.tag,
        role: person.role,
        type: "Role",
        imageUrl: this.getPlexImageUrl(person.thumb) || undefined,
        url: this.getPlexPersonWebUrl(person.tagKey),
      })),
      ...(item.Director ?? []).map((person) => ({
        name: person.tag,
        type: "Director",
        imageUrl: this.getPlexImageUrl(person.thumb) || undefined,
        url: this.getPlexPersonWebUrl(person.tagKey),
      })),
    ];
    return people.length > 0 ? people.slice(0, 12) : undefined;
  }

  /**
   * Plex 演员（人物）的页面地址。
   *
   * 人物不是普通 item，页面形式为
   * `{webBaseUrl}#!/provider/tv.plex.provider.discover/details?key=%2Flibrary%2Fpeople%2F{tagKey}`；
   * `tagKey` 缺失（旧刮削器 / 本地人物）时返回 undefined —— chip 变成不可点，而不是给一个死链。
   */
  private getPlexPersonWebUrl(tagKey?: string): string | undefined {
    if (!tagKey) return undefined;
    const key = encodeURIComponent(`/library/people/${tagKey}`);
    return `${this.webBaseUrl}#!/provider/tv.plex.provider.discover/details?key=${key}`;
  }

  /**
   * 图片地址：
   * - 服务器本地相对路径（`/library/metadata/…`）→ 拼服务器地址并带 token（这就是海报可用的方式）；
   * - **外部绝对地址**（人物头像常是 `https://metadata-static.plex.tv/…`）→ 浏览器直连会被拦，
   *   改由 PMS 的 `/photo/:/transcode?url=…` 代理，只与本机服务器通信、token 也不外发。
   */
  private getPlexImageUrl(path?: string): string {
    if (!path) return "";

    if (/^https?:\/\//i.test(path)) {
      const params = new URLSearchParams({
        url: path,
        width: "240",
        height: "320",
        minSize: "1",
        upscale: "1",
      });
      params.set("X-Plex-Token", this.config.auth.apikey);
      return urlJoin(this.apiBaseUrl, `/photo/:/transcode?${params.toString()}`);
    }

    return urlJoin(this.apiBaseUrl, `${path}?X-Plex-Token=${this.config.auth.apikey}`);
  }

  /** 制片公司：季/集条目上通常只有 parentStudio */
  private getPlexStudios(item: IPlexSearchItem): string[] | undefined {
    const studio = item.studio ?? (item as IPlexRecentlyAddedItem).parentStudio;
    return studio ? [studio] : undefined;
  }

  private getPlexPlayedPercentage(item: IPlexSearchItem): number | undefined {
    // 季/剧集：列表里没有 UserData，但 viewedLeafCount/leafCount 就是已看集数占比
    if (item.leafCount && typeof item.viewedLeafCount === "number") {
      return Math.min(100, Math.round((item.viewedLeafCount / item.leafCount) * 100));
    }

    if ((item.viewCount ?? 0) > 0 && !item.viewOffset) return 100;
    if (!item.viewOffset || !item.duration) return item.viewCount ? 100 : undefined;
    return Math.min(100, Math.max(0, Math.round((item.viewOffset / item.duration) * 100)));
  }

  /**
   * 调研 B12：详情弹窗按需拉取单条目（`/library/metadata/{ratingKey}`，这个接口带 `Stream[]` 与 `Role[]`）。
   * 拉不到时返回 undefined，UI 静默降级。
   */
  public override async getItemDetail(itemId: string): Promise<IMediaServerItem<IPlexSearchItem> | undefined> {
    try {
      const response = await this.request<IPlexJsonResponse<IPlexSearchData>>(`/library/metadata/${itemId}`);
      const item = response.data?.MediaContainer?.Metadata?.[0];
      if (response.status === 200 && item) {
        return this.buildPlexMediaItem(item, await this.getServerIdentity());
      }
    } catch (e) {
      // 忽略：详情拿不到就只展示列表已有的信息
    }
    return undefined;
  }

  /**
   * 调研 C14 / C20：**按需**生成媒体库概览。
   * 遍历 `/library/sections` 的每个媒体库并分页取条目，就地聚合后只回传统计结果。
   */
  public override async getLibraryOverview(
    options: IMediaServerOverviewOptions = {},
  ): Promise<IMediaServerOverview | undefined> {
    const pageSize = Math.max(1, Math.min(options.pageSize ?? 200, 500));
    const maxItems = Math.max(pageSize, options.maxItems ?? 20000);
    const accumulator = createOverviewAccumulator();
    const identity = await this.getServerIdentity();

    const sectionsResponse =
      await this.request<IPlexJsonResponse<{ Directory?: Array<{ key: string; type: string }> }>>("/library/sections");
    const sections = sectionsResponse.data?.MediaContainer?.Directory ?? [];

    let truncated = false;
    for (const section of sections) {
      if (truncated) break;

      let startIndex = 0;
      while (true) {
        const limit = Math.min(pageSize, maxItems);
        const response = await this.request<IPlexJsonResponse<IPlexSearchData>>(
          `/library/sections/${section.key}/all`,
          { params: { "X-Plex-Container-Start": startIndex, "X-Plex-Container-Size": limit, includeGuids: 1 } },
        );
        const container = response.data?.MediaContainer;
        const items = (container?.Metadata ?? []).filter((item) => ["movie", "show", "season"].includes(item.type));
        if (items.length === 0) break;

        for (const item of items) {
          accumulator.add(this.buildPlexMediaItem(item, identity));
        }
        startIndex += items.length;

        if (items.length < limit) break;
        if (startIndex >= maxItems) {
          truncated = true;
          break;
        }
      }
    }

    return accumulator.build(this.config.id!, truncated);
  }

  /** 单条目映射：搜索结果、详情与概览共用同一套字段 */
  private buildPlexMediaItem(
    item: IPlexSearchItem | IPlexRecentlyAddedItem,
    serverIdentity: string | undefined,
    options: { withParentTitle?: boolean } = {},
  ): IMediaServerItem<IPlexSearchItem | IPlexRecentlyAddedItem> {
    const media = (item as IPlexSearchItem).Media?.[0];
    const part = media?.Part?.[0];
    const streams = part?.Stream ?? [];
    const videoStream = streams.find((stream) => stream.streamType === 1);
    const hasStreams = streams.length > 0;
    const isPlayed = (item.viewCount ?? 0) > 0;

    // 季/集条目的剧名在 parentTitle 上（只有 IPlexRecentlyAddedItem 声明了它）
    const parentTitle = (item as IPlexRecentlyAddedItem).parentTitle;

    const mediaItem: IMediaServerItem<IPlexSearchItem | IPlexRecentlyAddedItem> = {
      server: this.config.id!,
      id: item.ratingKey ?? item.key.replace(/\/children$/, ""),
      // 搜索/概览里用「剧名 (集名)」避免季/集条目重名；继续观看是单集视图，只留集名（UI 自己拼 SxxExx）
      name: (options.withParentTitle ?? true) && parentTitle ? `${parentTitle} (${item.title})` : item.title,
      url: `${this.webBaseUrl}#!/server/${serverIdentity}/details?key=${encodeURIComponent(item.key.replace(/\/children$/, ""))}`,
      type: item.type.charAt(0).toUpperCase() + item.type.slice(1),
      description: item.summary || (item as IPlexRecentlyAddedItem).parentSummary || "",
      format: media?.container ?? "",
      size: part?.size ?? 0,
      duration: item.duration ?? 0,
      poster: this.getPlexImageUrl(item.thumb ?? (item as IPlexRecentlyAddedItem).parentThumb),
      tags: item.Genre?.map((tag) => ({ name: tag.tag, url: "" })) ?? [],
      rating: item.audienceRating ?? "-",
      streams: streams
        .filter((stream) => stream.streamType === 1 || stream.streamType === 2 || stream.streamType === 3)
        .map((stream) => ({
          title: stream.displayTitle ?? stream.title ?? stream.language ?? stream.codec ?? "",
          type: stream.streamType === 1 ? "Video" : stream.streamType === 2 ? "Audio" : "Subtitle",
          format: stream.codec ?? "",
        })),
      // 调研 A2：Plex 的流明细来自 Media[].Part[].Stream[]
      mediaInfo:
        hasStreams || media
          ? {
              video: videoStream
                ? {
                    width: videoStream.width ?? media?.width,
                    height: videoStream.height ?? media?.height,
                    resolution: media?.videoResolution
                      ? `${media.videoResolution}`.replace(/k$/i, "K").replace(/^(\d+)$/, "$1p")
                      : getResolutionLabel(videoStream.width ?? media?.width, videoStream.height ?? media?.height),
                    codec: videoStream.codec ?? media?.videoCodec,
                    profile: videoStream.profile ?? media?.videoProfile,
                    videoRange: videoStream.doviPresent
                      ? "DolbyVision"
                      : videoStream.colorTrc === "smpte2084"
                        ? "HDR10"
                        : videoStream.colorTrc === "arib-std-b67"
                          ? "HLG"
                          : undefined,
                    bitrate: videoStream.bitrate ?? media?.bitrate,
                    frameRate: videoStream.frameRate ? Number(videoStream.frameRate) : undefined,
                  }
                : undefined,
              audio: streams
                .filter((stream) => stream.streamType === 2)
                .map((stream) => ({
                  title: stream.displayTitle ?? stream.title,
                  codec: stream.codec,
                  language: normalizeLanguage(stream.language ?? stream.languageCode),
                  channels: stream.channels,
                  channelLayout: stream.audioChannelLayout,
                  isDefault: stream.selected,
                })),
              subtitle: streams
                .filter((stream) => stream.streamType === 3)
                .map((stream) => ({
                  title: stream.displayTitle ?? stream.title,
                  codec: stream.codec,
                  language: normalizeLanguage(stream.language ?? stream.languageCode),
                  isExternal: !!stream.key,
                  isDefault: stream.selected,
                })),
            }
          : undefined,
      // 调研 A3 / A4 / A5
      path: part?.file,
      dateCreated: item.addedAt ? new Date(item.addedAt * 1000).toISOString() : undefined,
      externalUrls: item.Guid?.length
        ? [{ name: "Plex", url: `${this.webBaseUrl}#!/server/${serverIdentity}/details?key=${item.key}` }]
        : undefined,
      // 调研 B7–B12
      providerIds: this.parseProviderIds(item.Guid),
      productionYear: item.year ?? (item as IPlexRecentlyAddedItem).parentYear,
      officialRating: item.contentRating,
      criticRating: item.rating,
      studios: this.getPlexStudios(item),
      mediaSourceCount: (item as IPlexSearchItem).Media?.length,
      seriesName: (item as IPlexRecentlyAddedItem).parentTitle,
      childCount: item.leafCount,
      recursiveItemCount: item.leafCount,
      indexNumber: item.type === "episode" ? item.index : undefined,
      parentIndexNumber: item.type === "episode" ? item.parentIndex : undefined,
      isHd: media?.videoResolution ? media.videoResolution !== "sd" : undefined,
      width: media?.width ?? videoStream?.width,
      height: media?.height ?? videoStream?.height,
      labels: item.Label?.map((label) => label.tag),
      taglines: item.tagline ? [item.tagline] : undefined,
      people: this.parsePeople(item),
      user: {
        IsFavorite: false, // 搜索结果里 Plex 不返回收藏状态
        IsPlayed: isPlayed,
        playCount: item.viewCount,
        playbackPosition: item.viewOffset ? item.viewOffset / 1000 : undefined,
        playedPercentage: this.getPlexPlayedPercentage(item),
        lastPlayedDate: item.lastViewedAt ? new Date(item.lastViewedAt * 1000).toISOString() : undefined,
      },
      raw: item, // Store the raw data for reference
    };

    return mediaItem;
  }

  /**
   * 调研 C18：继续观看。Plex 的对应接口是 `/library/onDeck`（按最近观看倒序，天然就是「继续观看」流）。
   */
  public override async getResumeItems(limit = 24): Promise<IMediaServerItem[] | undefined> {
    try {
      const serverIdentity = await this.getServerIdentity();
      const response = await this.request<IPlexJsonResponse<IPlexSearchData>>("/library/onDeck", {
        params: {
          "X-Plex-Container-Start": 0,
          "X-Plex-Container-Size": limit,
          includeGuids: 1,
        },
      });

      return (response.data?.MediaContainer?.Metadata ?? [])
        .filter((item) => ["movie", "episode"].includes(item.type))
        .map((item) => this.buildPlexMediaItem(item, serverIdentity, { withParentTitle: false }));
    } catch (e) {
      return [];
    }
  }

  /**
   * 调研 C18：收藏 = Plex 的「观看列表（Watchlist）」。
   *
   * 这个列表属于 **Plex.tv 账号**而不是 PMS，直接打 `discover.provider.plex.tv`，
   * 同一个 X-Plex-Token 即可；条目是云端元数据（`metadata-static.plex.tv` 的绝对封面地址）。
   * 没外网 / token 过期时返回空数组，不影响其它视图。
   */
  public override async getFavoriteItems(limit = 48): Promise<IMediaServerItem[] | undefined> {
    try {
      const response = await axios.request<IPlexJsonResponse<{ Metadata?: IPlexWatchlistItem[] }>>({
        baseURL: Plex.DISCOVER_BASE,
        url: "/library/sections/watchlist/all",
        method: "GET",
        timeout: this.config.timeout,
        params: {
          "X-Plex-Container-Start": 0,
          "X-Plex-Container-Size": Math.max(1, limit),
        },
        headers: {
          Accept: "application/json",
          "X-Plex-Token": this.config.auth.apikey,
          "X-Plex-Client-Identifier": "pt-depiler-media-server",
        },
      });

      const items = response.data?.MediaContainer?.Metadata ?? [];
      return items.map((item) => this.buildWatchlistItem(item));
    } catch (e) {
      return [];
    }
  }

  private buildWatchlistItem(item: IPlexWatchlistItem): IMediaServerItem {
    const discoverKey = item.key ?? "";
    return {
      server: this.config.id!,
      id: item.ratingKey ?? discoverKey,
      name: item.title ?? item.originalTitle ?? "",
      // 优先落 Plex 公共页（不登录也能看），没有再退回本地 Web 的 Discover 详情路由
      url:
        item.publicPagesURL ||
        `${this.webBaseUrl}#!/provider/tv.plex.provider.discover/details?key=${encodeURIComponent(discoverKey)}`,
      type: item.type === "movie" ? "Movie" : item.type === "show" ? "Series" : (item.type ?? "Video"),
      description: item.summary ?? "",
      duration: item.duration ?? 0,
      // 观看列表的封面是 metadata-static.plex.tv 的绝对地址，浏览器直连打不开 → 走 PMS 代理
      poster: this.getPlexImageUrl(item.thumb),
      tags: (item.Genre ?? []).map((genre) => ({ name: genre.tag, url: "" })),
      rating: typeof item.audienceRating === "number" ? item.audienceRating : undefined,
      productionYear: item.year,
      user: {
        IsFavorite: true,
        IsPlayed: false,
        playbackPosition: 0,
      },
      raw: item,
    } as IMediaServerItem;
  }

  /**
   * 调研 C18：媒体库列表（`/library/sections`）。Plex 的 section 与 Emby 的 View 同义，
   * 封面用 `thumb`（库合成图），点卡片打开 `#!/server/{id}/library/sections/{key}/all`。
   */
  public override async getLibraries(): Promise<IMediaServerLibrary[] | undefined> {
    try {
      const serverIdentity = await this.getServerIdentity();
      const response = await this.request<IPlexJsonResponse<{ Directory?: IPlexSection[] }>>("/library/sections");
      if (!serverIdentity) return [];

      return (response.data?.MediaContainer?.Directory ?? []).map((section) => ({
        server: this.config.id!,
        id: section.key,
        name: section.title,
        url: `${this.webBaseUrl}#!/server/${serverIdentity}/library/sections/${section.key}/all`,
        collectionType: section.type,
        poster: section.thumb ? this.getPlexImageUrl(section.thumb) : undefined,
      }));
    } catch (e) {
      return [];
    }
  }

  public override async getSearchResult(
    keywords: string = "",
    config: IMediaServerSearchOptions = {},
  ): Promise<IMediaServerSearchResult> {
    // 预定义搜索结果
    const result: IMediaServerSearchResult<IPlexSearchItem> = {
      status: EResultParseStatus.unknownError,
      items: [],
    };

    const serverIdentity = await this.getServerIdentity();

    // 生成基本请求参数
    let requestConfig: AxiosRequestConfig = { params: {} };
    config.startIndex = requestConfig.params["X-Plex-Container-Start"] = config.startIndex ?? 0;
    config.limit = requestConfig.params["X-Plex-Container-Size"] = config.limit ?? 50;
    requestConfig = toMerged(requestConfig, this.config.defaultSearchExtraRequestConfig ?? {});

    try {
      // 从服务器获取最新数据 /library/recentlyAdded
      let url = "/library/recentlyAdded";

      // 如果有 keywords 则进行搜索 /search?query=string   注意两个接口返回略有不同
      if (keywords !== "") {
        url = "/search";
        requestConfig.params.query = keywords;
      }

      const resp = await this.request<IPlexJsonResponse<IPlexSearchData>>(url, requestConfig);

      const items = resp?.data?.MediaContainer?.Metadata ?? [];
      for (const item of items) {
        result.items.push(this.buildPlexMediaItem(item, serverIdentity));
      }
      result.options = config;
      result.status = EResultParseStatus.success;
    } catch (e) {
      if (e instanceof AxiosError && e.response?.status === 401) {
        result.status = EResultParseStatus.needLogin;
      }
    }

    return result;
  }
}

import {
  IMediaServerItem,
  IMediaServerLibrary,
  IMediaServerMetadata,
  IMediaServerOverview,
  IMediaServerOverviewOptions,
  IMediaServerSearchOptions,
  IMediaServerSearchResult,
} from "../types.ts";
import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from "axios";
import { toMerged } from "es-toolkit";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { md5 } from "@noble/hashes/legacy.js";
import { IEmbyQueryItem, IEmbyViewItem, IMediaBrowserConfig, MediaBrowser } from "./emby.ts";

export const mediaServerMetaData: IMediaServerMetadata = {
  description: "绿联影视（UGREEN NAS）媒体服务器，通过绿联 NAS 内置的 Emby 兼容接口搜索影视库",
  warning: [
    "地址填写绿联 NAS 的访问地址（如 https://192.168.1.2:9443），无须追加 /emby；只填写主机名时默认使用 https://<主机>:9443。",
    "使用绿联 NAS 账号登录（与网页端登录的账号密码一致）。绿联 NAS 使用自签名 HTTPS 证书，请先在浏览器中访问并信任该证书，或改用受信任的 HTTPS 反向代理地址。",
    "如果填写的是 http:// 开头的地址，仅在已经通过反向代理提供 HTTP 访问时使用。",
  ],
  auth_field: ["username", "password"],
} as const;

interface IUgreenConfig extends IMediaBrowserConfig {
  type: "ugreen";
  auth: IMediaBrowserConfig["auth"] & {
    username: string;
    password: string;
  };
}

export const mediaServerConfig: IUgreenConfig = {
  type: "ugreen",
  name: "绿联影视",
  address: "",
  auth: {
    username: "",
    password: "",
    apikey: "",
    userId: "",
  },
  timeout: 5000,
};

interface IUgreenSession {
  token: string;
  userId: string;
  username: string;
}

/**
 * 绿联影视的公开媒体服务挂在 `/emby` 下，和 Emby 使用同一套条目模型，因此直接复用
 * {@link MediaBrowser} 的请求、映射与概览逻辑，只替换登录方式、地址归一化与 Web UI 链接。
 */
export default class Ugreen extends MediaBrowser<IUgreenConfig, IEmbyQueryItem> {
  private static sessionCache = new Map<string, IUgreenSession>();
  private static pendingLogins = new Map<string, Promise<IUgreenSession>>();

  constructor(options: IUgreenConfig) {
    // auth 浅拷贝：登录成功后只把 token/userId 写进实例自己的 config，避免改动外部传入的配置对象
    super({ ...options, auth: { ...options.auth } });
  }

  /** 服务根地址（协议 + 主机 + 端口），绿联默认 HTTPS 9443 */
  private get origin(): string {
    return normalizeUgreenAddress(this.config.address);
  }

  public override get apiBaseUrl(): string {
    return this.origin ? `${this.origin}/emby` : "";
  }

  public get webBaseUrl(): string {
    return this.origin;
  }

  private get cacheKey(): string {
    return [this.origin, this.config.auth.username?.trim() ?? "", this.config.auth.password ?? ""].join("|");
  }

  /** 传给 X-Emby-Authorization 的稳定设备标识 */
  private get deviceId(): string {
    return "ptd-" + bytesToHex(md5(utf8ToBytes(this.origin || "pt-depiler"))).slice(0, 24);
  }

  private authHeader(token = ""): string {
    const parts = ['Client="PT-depiler"', 'Device="PT-depiler"', `DeviceId="${this.deviceId}"`, 'Version="0.0.6"'];
    if (token) {
      parts.push(`Token="${token}"`);
    }
    return `MediaBrowser ${parts.join(", ")}`;
  }

  protected override get authHeaders(): Record<string, string> {
    const token = this.config.auth.apikey ?? "";
    return {
      "X-Emby-Authorization": this.authHeader(token),
      "X-Emby-Token": token,
    };
  }

  private async login(force = false): Promise<IUgreenSession> {
    const username = this.config.auth.username?.trim();
    const password = this.config.auth.password ?? "";
    if (!username || !password) {
      throw new Error("请先填写绿联 NAS 的用户名与密码");
    }

    const key = this.cacheKey;
    if (force) {
      Ugreen.sessionCache.delete(key);
    } else {
      const cached = Ugreen.sessionCache.get(key);
      if (cached) return cached;
      const pending = Ugreen.pendingLogins.get(key);
      if (pending) return pending;
    }

    const promise = (async () => {
      const response = await axios.request<any>({
        baseURL: this.apiBaseUrl,
        url: "/Users/AuthenticateByName",
        method: "POST",
        data: { Username: username, Pw: password },
        headers: {
          "X-Emby-Authorization": this.authHeader(),
          Accept: "application/json",
        },
        timeout: this.config.timeout,
      });

      const data = response.data ?? {};
      const token = String(data?.AccessToken ?? "").trim();
      const userId = String(data?.User?.Id ?? data?.UserId ?? data?.UserID ?? "").trim();
      if (!token || !userId) {
        throw new Error("绿联影视登录响应缺少 AccessToken 或 UserId");
      }

      const session: IUgreenSession = {
        token,
        userId,
        username: String(data?.User?.Name ?? username),
      };
      Ugreen.sessionCache.set(key, session);
      return session;
    })();

    Ugreen.pendingLogins.set(key, promise);
    try {
      return await promise;
    } finally {
      if (Ugreen.pendingLogins.get(key) === promise) {
        Ugreen.pendingLogins.delete(key);
      }
    }
  }

  private async ensureSession(force = false): Promise<IUgreenSession> {
    const session = await this.login(force);
    // 基类通过 config.auth.apikey / userId 拼鉴权头与用户维度路径，这里同步到实例自己的配置副本
    this.config.auth.apikey = session.token;
    this.config.auth.userId = session.userId;
    return session;
  }

  /**
   * 绿联的 Emby 兼容层通过查询参数 `api_key` 或 `X-Emby-Authorization` 里的 Token 鉴权。
   * 这里两者都带上，并在令牌过期（401/403）时清掉缓存重新登录一次。
   */
  protected override async request<T = any, D = any>(
    url: string,
    config: AxiosRequestConfig<D> = {},
  ): Promise<AxiosResponse<T, D>> {
    const send = async (session: IUgreenSession) => {
      const requestConfig: AxiosRequestConfig<D> = {
        ...config,
        params: { ...config.params, api_key: session.token },
      };
      return await super.request<T, D>(url, requestConfig);
    };

    const session = await this.ensureSession();
    try {
      return await send(session);
    } catch (e) {
      if (e instanceof AxiosError && [401, 403].includes(e.response?.status ?? 0)) {
        await this.ensureSession(true);
        const retried = await send(await this.ensureSession());
        return retried;
      }
      throw e;
    }
  }

  public override async ping(): Promise<boolean> {
    try {
      await this.ensureSession();
      const response = await this.request<any>(`/Users/${encodeURIComponent(this.config.auth.userId)}/Views`, {
        method: "GET",
      });
      const data = response.data;
      return response.status === 200 && !!data && typeof data === "object";
    } catch {
      return false;
    }
  }

  public override async getSearchResult(
    keywords: string = "",
    options: IMediaServerSearchOptions = {},
  ): Promise<IMediaServerSearchResult> {
    await this.ensureSession();
    return await super.getSearchResult(keywords, options);
  }

  public override async getItemDetail(itemId: string): Promise<IMediaServerItem | undefined> {
    await this.ensureSession();
    return await super.getItemDetail(itemId);
  }

  public override async getResumeItems(limit = 24): Promise<IMediaServerItem[] | undefined> {
    await this.ensureSession();
    return await super.getResumeItems(limit);
  }

  public override async getFavoriteItems(limit = 48): Promise<IMediaServerItem[] | undefined> {
    await this.ensureSession();
    const items = await super.getFavoriteItems(limit);
    // 绿联兼容层可能忽略 Filters=IsFavorite；这里再按 UserData.IsFavorite 过滤一次
    return items?.filter((item) => item.user?.IsFavorite);
  }

  public override async getLibraries(): Promise<IMediaServerLibrary[] | undefined> {
    await this.ensureSession();
    return await super.getLibraries();
  }

  public override async getLibraryOverview(
    options: IMediaServerOverviewOptions = {},
  ): Promise<IMediaServerOverview | undefined> {
    await this.ensureSession();
    return await super.getLibraryOverview(options);
  }

  protected override buildSearchRequest(
    keywords: string,
    config: IMediaServerSearchOptions,
  ): { url: string; requestConfig: AxiosRequestConfig } {
    const userId = this.config.auth.userId;
    const requestConfig: AxiosRequestConfig = { params: {} };

    if (keywords.trim() !== "") {
      if (keywords.startsWith("imdb|")) {
        requestConfig.params["AnyProviderIdEquals"] = "imdb." + keywords.split("|")[1];
      } else {
        requestConfig.params["SearchTerm"] = keywords;
      }
    } else {
      requestConfig.params["SortBy"] = "DateCreated";
      requestConfig.params["SortOrder"] = "Descending";
    }

    requestConfig.params["IncludeItemTypes"] = "Movie,Series,Video";
    requestConfig.params["Recursive"] = true;
    config.startIndex = requestConfig.params["StartIndex"] = config.startIndex ?? 0;
    config.limit = requestConfig.params["Limit"] = config.limit ?? 50;
    requestConfig.params["Fields"] =
      "BasicSyncInfo,Path,Status,ExternalUrls,CommunityRating,MediaSources,DisplayPreferences,Genres,DateCreated,Overview,ExtraIds," +
      this.listExtraFields.join(",");

    return {
      url: `/Users/${encodeURIComponent(userId)}/Items`,
      requestConfig: toMerged(requestConfig, this.config.defaultSearchExtraRequestConfig ?? {}),
    };
  }

  protected override buildItemDetailRequest(
    itemId: string,
    fields: string[],
  ): { url: string; requestConfig: AxiosRequestConfig } {
    return {
      url: `/Users/${encodeURIComponent(this.config.auth.userId)}/Items/${encodeURIComponent(itemId)}`,
      requestConfig: { params: { Fields: fields.join(",") } },
    };
  }

  protected override buildOverviewRequest(
    startIndex: number,
    limit: number,
    fields: string[],
  ): { url: string; requestConfig: AxiosRequestConfig } {
    const requestConfig: AxiosRequestConfig = {
      params: {
        Recursive: true,
        IncludeItemTypes: "Movie,Series",
        SortBy: "DateCreated",
        SortOrder: "Descending",
        StartIndex: startIndex,
        Limit: limit,
        Fields: fields.join(","),
      },
    };
    return {
      url: `/Users/${encodeURIComponent(this.config.auth.userId)}/Items`,
      requestConfig: toMerged(requestConfig, this.config.defaultSearchExtraRequestConfig ?? {}),
    };
  }

  protected override buildUserListRequest(
    kind: "resume" | "favorite" | "views",
    userId: string,
    limit: number,
    fields: string[],
  ): { url: string; requestConfig: AxiosRequestConfig } {
    switch (kind) {
      case "resume":
        return {
          url: `/Users/${encodeURIComponent(userId)}/Items/Resume`,
          requestConfig: {
            params: {
              Limit: limit,
              MediaTypes: "Video",
              SortBy: "DatePlayed",
              SortOrder: "Descending",
              Fields: fields.join(","),
            },
          },
        };
      case "favorite":
        return {
          url: `/Users/${encodeURIComponent(userId)}/Items`,
          requestConfig: {
            params: {
              Filters: "IsFavorite",
              Recursive: true,
              IncludeItemTypes: "Movie,Series",
              Limit: limit,
              Fields: fields.join(","),
            },
          },
        };
      case "views":
        return {
          url: `/Users/${encodeURIComponent(userId)}/Views`,
          requestConfig: { method: "GET" },
        };
    }
  }

  protected override getPosterUrl(item: IEmbyQueryItem): string {
    if (!item?.Id) return "";
    const tag = item.ImageTags?.Primary;
    const query = new URLSearchParams({
      api_key: this.config.auth.apikey ?? "",
      maxWidth: "400",
    });
    if (tag) query.set("tag", tag);
    return `${this.apiBaseUrl}/Items/${encodeURIComponent(item.Id)}/Images/Primary?${query.toString()}`;
  }

  protected override getLibraryPosterUrl(view: IEmbyViewItem): string {
    const query = new URLSearchParams({
      api_key: this.config.auth.apikey ?? "",
      maxWidth: "320",
    });
    return `${this.apiBaseUrl}/Items/${encodeURIComponent(view.Id)}/Images/Primary?${query.toString()}`;
  }

  /**
   * 绿联的网页端入口；条目级深链没有公开稳定路径，统一打开 NAS 首页。
   * 附带条目标识查询串：既不影响首页加载，也能让前端按 url 去重时区分不同条目。
   */
  protected override getItemWebUrl(item: IEmbyQueryItem): string {
    return this.webBaseUrl ? `${this.webBaseUrl}/?ptd_item=${encodeURIComponent(item.Id)}` : "";
  }

  protected override getLibraryWebUrl(view: IEmbyViewItem): string {
    return this.webBaseUrl ? `${this.webBaseUrl}/?ptd_library=${encodeURIComponent(view.Id)}` : "";
  }

  protected override getPersonWebUrl(_personId: string, _serverId?: string): string {
    return this.webBaseUrl;
  }

  protected override getTagWebUrl(_tag: IEmbyQueryItem["GenreItems"][number], _item: IEmbyQueryItem): string {
    return this.webBaseUrl;
  }
}

/**
 * 地址归一化：绿联 NAS 的 Web/媒体服务默认是 HTTPS 9443。
 * 支持用户粘贴 `https://ip:9443/#/...`、`https://ip:9443/web/...` 等地址，只取 origin。
 */
export function normalizeUgreenAddress(address?: string): string {
  let raw = (address ?? "").trim();
  if (!raw) return "";
  const hasScheme = /^https?:\/\//i.test(raw);
  if (!hasScheme) {
    raw = `https://${raw}`;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw.replace(/\/+$/, "").replace(/\/(?:web|emby)(?:\/.*)?$/i, "");
  }

  if (!hasScheme) {
    const authority = raw.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/, 1)[0];
    const hasExplicitPort = /:\d+$/.test(authority) || /^\[[^\]]+\]:\d+$/.test(authority);
    if (!hasExplicitPort && !url.port) {
      url.port = "9443";
    }
  }

  return url.origin;
}

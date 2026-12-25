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
} from "../types.ts";
import axios, { AxiosError } from "axios";
import { EResultParseStatus } from "@ptd/site";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { md5 } from "@noble/hashes/legacy.js";
import { createOverviewAccumulator, getResolutionLabel } from "../utils.ts";

export const mediaServerMetaData: IMediaServerMetadata = {
  description: "极空间影视（极影视）媒体服务器，直连极空间 NAS 的影视接口搜索媒体库",
  warning: [
    "地址填写极空间 NAS 的访问地址（如 http://192.168.1.2:5055，或 HTTPS 的 https://192.168.1.2:5050），无须追加路径；只填写主机名时默认使用 http://<主机>:5055。",
    "使用极空间账号密码登录。若账号开启了二次验证，请先在极空间网页端/客户端完成验证，或直接填写 token。",
    "token 可选：可从已登录的极空间桌面客户端配置（vuex.json 的 state.user.token）中获取；填写 token 后无需账号密码。",
    "nasId 可选：通常会自动从 NAS 获取；若接口提示缺少 nasid，可手动填写。",
  ],
  auth_field: [
    { name: "username", required: false, message: "极空间账号（填写 token 时可留空）" },
    { name: "password", required: false, message: "极空间账号密码（填写 token 时可留空）" },
    { name: "token", required: false, message: "可选：已有登录 token；填写后跳过账号密码登录" },
    { name: "nasId", required: false, message: "可选：NAS ID（通常自动获取）" },
  ],
} as const;

interface IZSpaceConfig extends IMediaServerBaseConfig {
  type: "zspace";
  auth: {
    username?: string;
    password?: string;
    token?: string;
    nasId?: string;
  };
}

export const mediaServerConfig: IZSpaceConfig = {
  type: "zspace",
  name: "极空间影视",
  address: "",
  auth: {
    username: "",
    password: "",
    token: "",
    nasId: "",
  },
  timeout: 8000,
};

/** 极空间网页端使用的接口版本号 */
const ZSPACE_API_VERSION = "2.3.2026042401";
const ZSPACE_DEVICE_NAME = "PT-depiler";
const ZSPACE_AUTH_CODES = new Set(["401", "403", "n001401", "n001403", "n001412", "n001414"]);
/** 单页上限：部分极影视版本的 `/zvideo/video/v2/list` 超过 10 条会直接返回空列表 */
const ZSPACE_LIST_PAGE_FALLBACK = 10;

interface IZSpaceSession {
  token: string;
  nasId: string;
}

interface IZSpaceLibrary {
  id: string;
  name: string;
  count?: number;
  raw: Record<string, any>;
}

class ZSpaceApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ZSpaceApiError";
    this.code = code;
  }
}

class ZSpaceAuthError extends ZSpaceApiError {
  constructor(code: string, message: string) {
    super(code, message);
    this.name = "ZSpaceAuthError";
  }
}

export default class ZSpace extends AbstractMediaServer<IZSpaceConfig> {
  private static sessionCache = new Map<string, IZSpaceSession>();
  private static pendingLogins = new Map<string, Promise<IZSpaceSession>>();
  private static rawCache = new Map<string, Record<string, any>>();
  private static posterUrlCache = new Map<string, string>();

  private librariesPromise?: Promise<IZSpaceLibrary[]>;
  private libraryRowsCache = new Map<string, { rows: Record<string, any>[]; done: boolean }>();
  private listPageLimit = 200;
  private cookiesSyncedKey = "";

  private get origin(): string {
    return normalizeZSpaceAddress(this.config.address);
  }

  private get webBaseUrl(): string {
    return this.origin ? `${this.origin}/zvideo/` : "";
  }

  private get cacheKey(): string {
    const auth = this.config.auth;
    return [
      this.origin,
      auth.username?.trim() ?? "",
      auth.password ?? "",
      auth.token?.trim() ?? "",
      auth.nasId?.trim() ?? "",
    ].join("|");
  }

  private get deviceId(): string {
    return bytesToHex(md5(utf8ToBytes(`pt-depiler-zspace|${this.origin}`)));
  }

  private get commonAuthParams(): Record<string, string> {
    return {
      plat: "web",
      version: ZSPACE_API_VERSION,
      device_id: this.deviceId,
      _l: "zh_cn",
    };
  }

  private makeApiError(code: string, message?: string): ZSpaceApiError {
    const msg = message?.trim() || "极空间接口请求失败";
    const normalizedCode = code.trim().toLowerCase();
    const isAuth =
      ZSPACE_AUTH_CODES.has(normalizedCode) ||
      /(token|unauthori[sz]ed|expired|登录|登陆|过期|失效|密码|账号|帐号|认证|权限)/i.test(msg);
    return isAuth ? new ZSpaceAuthError(code, msg) : new ZSpaceApiError(code, msg);
  }

  private async performLogin(): Promise<IZSpaceSession> {
    const auth = this.config.auth;
    const tokenOverride = auth.token?.trim();
    const configuredNasId = auth.nasId?.trim();

    if (tokenOverride) {
      let nasId = configuredNasId ?? "";
      if (!nasId) {
        try {
          const pub = await this.fetchPublicKey();
          nasId = pickString(pub, ["nasid", "nas_id", "nasId"]) ?? "";
        } catch {
          // token 登录时不强依赖 /key/pub；缺少 nasId 仍可尝试请求，失败时由调用方给出真实错误
        }
      }
      return { token: tokenOverride, nasId };
    }

    const username = auth.username?.trim();
    const password = auth.password?.trim();
    if (!username || !password) {
      throw new ZSpaceAuthError("-1", "请填写极空间账号与密码，或填写登录 token");
    }

    const pub = await this.fetchPublicKey();
    const publicKey = pickString(pub, ["key", "public_key", "pubkey"]);
    if (!publicKey) {
      throw new ZSpaceApiError("-1", "极空间 /key/pub 未返回 RSA 公钥");
    }

    const nasId = configuredNasId ?? pickString(pub, ["nasid", "nas_id", "nasId"]) ?? "";
    const encUsername = rsaEncryptPkcs1v15(username, publicKey);
    const encPassword = rsaEncryptPkcs1v15(password, publicKey);

    const form = new URLSearchParams({
      username: encUsername,
      password: encPassword,
      device_id: this.deviceId,
      device: ZSPACE_DEVICE_NAME,
      plat: "web",
      version: ZSPACE_API_VERSION,
      _l: "zh_cn",
    });
    if (nasId) form.set("nasid", nasId);

    const response = await axios.request<any>({
      baseURL: this.origin,
      url: `/auth/login?&rnd=${randomRnd()}&webagent=v2`,
      method: "POST",
      data: form.toString(),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: this.config.timeout,
      withCredentials: true,
    });
    const data = this.parseResponse<Record<string, any>>(response.data);
    const token = String(data?.token ?? "").trim();
    if (!token) {
      throw new ZSpaceApiError("-1", "极空间登录响应缺少 token");
    }
    const resolvedNasId = pickString(data, ["nasid", "nas_id", "nasId"]) ?? nasId;
    return { token, nasId: resolvedNasId };
  }

  private async login(force = false): Promise<IZSpaceSession> {
    const key = this.cacheKey;
    if (force) {
      ZSpace.sessionCache.delete(key);
    } else {
      const cached = ZSpace.sessionCache.get(key);
      if (cached) return cached;
      const pending = ZSpace.pendingLogins.get(key);
      if (pending) return pending;
    }

    const promise = (async () => {
      try {
        const session = await this.performLogin();
        ZSpace.sessionCache.set(key, session);
        return session;
      } catch (e) {
        if (e instanceof ZSpaceApiError) throw e;
        if (e instanceof AxiosError && [401, 403].includes(e.response?.status ?? 0)) {
          throw new ZSpaceAuthError(String(e.response?.status), e.message);
        }
        throw e;
      }
    })();

    ZSpace.pendingLogins.set(key, promise);
    try {
      return await promise;
    } finally {
      if (ZSpace.pendingLogins.get(key) === promise) {
        ZSpace.pendingLogins.delete(key);
      }
    }
  }

  private async fetchPublicKey(): Promise<Record<string, any>> {
    let response: any;
    try {
      response = await axios.request({
        baseURL: this.origin,
        url: "/key/pub?signme=1",
        method: "GET",
        timeout: this.config.timeout,
        withCredentials: true,
      });
    } catch (e) {
      if (e instanceof AxiosError && [401, 403].includes(e.response?.status ?? 0)) {
        throw new ZSpaceAuthError(String(e.response?.status), e.message);
      }
      throw e;
    }

    const data = response.data;
    if (!isRecord(data)) {
      throw new ZSpaceApiError("-1", "极空间 /key/pub 返回格式异常，请检查地址是否为极空间 NAS 服务");
    }
    const code = data.code !== undefined ? String(data.code) : "200";
    if (code !== "200") {
      throw this.makeApiError(code, pickString(data, ["msg", "message"]));
    }
    const payload = isRecord(data.data) ? data.data : data;
    return payload as Record<string, any>;
  }

  private parseResponse<T>(body: unknown): T {
    if (!isRecord(body)) {
      throw new ZSpaceApiError("-1", "极空间接口返回格式异常，请检查地址是否为极空间 NAS 服务");
    }
    const code = body.code !== undefined ? String(body.code) : "200";
    if (code !== "200") {
      throw this.makeApiError(code, pickString(body, ["msg", "message", "error"]));
    }
    return (body.data as T) ?? (body as T);
  }

  private async postForm<T>(endpoint: string, payload: Record<string, any>, session: IZSpaceSession): Promise<T> {
    const form = new URLSearchParams();
    const params: Record<string, any> = {
      ...this.commonAuthParams,
      token: session.token,
      ...(session.nasId ? { nasid: session.nasId } : {}),
      ...payload,
    };
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      form.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    }

    let response: any;
    try {
      response = await axios.request({
        baseURL: this.origin,
        url: `${endpoint}?&rnd=${randomRnd()}&webagent=v2`,
        method: "POST",
        data: form.toString(),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: this.config.timeout,
        withCredentials: true,
      });
    } catch (e) {
      if (e instanceof AxiosError && [401, 403].includes(e.response?.status ?? 0)) {
        throw new ZSpaceAuthError(String(e.response?.status), e.message);
      }
      throw e;
    }
    return this.parseResponse<T>(response.data);
  }

  private async request<T>(endpoint: string, payload: Record<string, any> = {}): Promise<T> {
    let session = await this.getSession();
    try {
      return await this.postForm<T>(endpoint, payload, session);
    } catch (e) {
      // 账号密码登录获得的 token 过期时，清缓存重新登录一次；手动填写的 token 不重试
      if (e instanceof ZSpaceAuthError && !this.config.auth.token?.trim()) {
        session = await this.getSession(true);
        return await this.postForm<T>(endpoint, payload, session);
      }
      throw e;
    }
  }

  private async getSession(force = false): Promise<IZSpaceSession> {
    const session = await this.login(force);
    await this.syncBrowserCookies(session);
    return session;
  }

  /**
   * 极空间网页端的影视接口还会校验 Cookie（尤其是反向代理/在线体验网关），
   * 而浏览器扩展页面无法直接设置 Cookie 请求头，因此通过后台 Service Worker 写入登录态 Cookie。
   * 在非扩展环境（如单元测试/Node）中静默跳过。
   */
  private async syncBrowserCookies(session: IZSpaceSession): Promise<void> {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.sendMessage || !this.origin) return;

    const syncKey = [this.origin, session.token, session.nasId, this.deviceId].join("|");
    if (this.cookiesSyncedKey === syncKey) return;
    this.cookiesSyncedKey = syncKey;

    try {
      const { sendMessage } = await import("@/messages.ts");
      const hostname = new URL(this.origin).hostname;
      const secure = this.origin.startsWith("https:");
      const expirationDate = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
      const cookieValues: Record<string, string> = {
        token: session.token,
        zenithtoken: session.token,
        nas_id: session.nasId,
        nasid: session.nasId,
        device_id: this.deviceId,
        plat: "web",
        version: ZSPACE_API_VERSION,
        _l: "zh_cn",
        app: "video",
      };

      for (const [name, value] of Object.entries(cookieValues)) {
        if (!value) continue;
        await sendMessage("removeCookie", { name, url: `${this.origin}/` });
        await sendMessage("setCookie", {
          name,
          value,
          url: `${this.origin}/`,
          domain: hostname,
          path: "/",
          secure,
          sameSite: secure ? "no_restriction" : "lax",
          expirationDate,
        });
      }
    } catch {
      // Cookie 同步只是兼容反向代理/体验网关的增强；失败时仍按请求参数中的 token 鉴权
    }
  }

  private async getLibrariesRaw(force = false): Promise<IZSpaceLibrary[]> {
    if (force) this.librariesPromise = undefined;
    if (!this.librariesPromise) {
      const promise = this.request<unknown>("/zvideo/classification/list", {}).then((data) => {
        const rows = extractRows(data);
        const libraries: IZSpaceLibrary[] = [];
        for (const row of rows) {
          const id = pickString(row, ["id", "classification_id", "library_id", "cid"]);
          if (!id) continue;
          const name = pickString(row, ["name", "classification_name", "title"]) ?? id;
          const count = firstNumber(row, ["collection_count", "collection_num", "count", "total", "num"]);
          libraries.push({ id, name, count, raw: row });
        }
        return libraries;
      });
      this.librariesPromise = promise;
      promise.catch(() => {
        if (this.librariesPromise === promise) this.librariesPromise = undefined;
      });
    }
    return await (this.librariesPromise as Promise<IZSpaceLibrary[]>);
  }

  public override async ping(): Promise<boolean> {
    try {
      await this.login();
      const libraries = await this.getLibrariesRaw(true);
      return Array.isArray(libraries);
    } catch {
      return false;
    }
  }

  private async fetchLibraryPage(libraryId: string, start: number, limit: number): Promise<Record<string, any>[]> {
    const data = await this.request<unknown>("/zvideo/video/v2/list", {
      classification_id: libraryId,
      start,
      limit,
      show_dir: 0,
    });
    return extractRows(data).map((row) => ({ classification_id: libraryId, ...row }));
  }

  /** 按 offset/limit 拉取某个媒体库的条目；自动适配单页上限并为超限返回空的 NAS 回退到 10 条 */
  private async fetchLibraryCollections(
    libraryId: string,
    offset: number,
    limit: number,
  ): Promise<Record<string, any>[]> {
    if (limit <= 0) return [];
    const rows: Record<string, any>[] = [];
    let fetched = 0;
    while (fetched < limit) {
      const requested = Math.min(this.listPageLimit, limit - fetched);
      const start = Math.max(0, offset) + fetched + 1;
      let page = await this.fetchLibraryPage(libraryId, start, requested);
      let effective = requested;
      if (page.length === 0 && requested > ZSPACE_LIST_PAGE_FALLBACK) {
        this.listPageLimit = ZSPACE_LIST_PAGE_FALLBACK;
        effective = ZSPACE_LIST_PAGE_FALLBACK;
        page = await this.fetchLibraryPage(libraryId, start, effective);
      }
      if (page.length === 0) break;
      rows.push(...page);
      fetched += page.length;
      if (page.length < effective) break;
    }
    return rows;
  }

  private async getLibraryRowsUpTo(libraryId: string, wanted: number): Promise<Record<string, any>[]> {
    let state = this.libraryRowsCache.get(libraryId);
    if (!state) {
      state = { rows: [], done: false };
      this.libraryRowsCache.set(libraryId, state);
    }
    while (!state.done && state.rows.length < wanted) {
      const need = Math.min(500, Math.max(wanted - state.rows.length, ZSPACE_LIST_PAGE_FALLBACK));
      const page = await this.fetchLibraryCollections(libraryId, state.rows.length, need);
      if (page.length === 0) {
        state.done = true;
        break;
      }
      state.rows.push(...page);
    }
    return state.rows;
  }

  private async listCollections(startIndex: number, limit: number): Promise<Record<string, any>[]> {
    const libraries = await this.getLibrariesRaw();
    const allRows: Record<string, any>[] = [];
    const targetEnd = startIndex + limit;
    for (const library of libraries) {
      if (allRows.length >= targetEnd) break;
      const rows = await this.getLibraryRowsUpTo(library.id, targetEnd - allRows.length);
      allRows.push(...rows);
    }
    return allRows.slice(startIndex, targetEnd);
  }

  public override async getLibraries(): Promise<IMediaServerLibrary[] | undefined> {
    const libraries = await this.getLibrariesRaw();
    return libraries.map((library) => ({
      server: this.config.id!,
      id: library.id,
      name: library.name,
      url: this.webBaseUrl ? `${this.webBaseUrl}?classification_id=${encodeURIComponent(library.id)}` : "",
      collectionType: pickString(library.raw, ["type", "category", "collection_type"]),
    }));
  }

  public override async getResumeItems(limit = 24): Promise<IMediaServerItem[] | undefined> {
    try {
      const data = await this.request<unknown>("/zvideo/video/v2/playlist", {
        start: 1,
        limit: Math.max(1, limit),
      });
      const rows = extractRows(data).slice(0, Math.max(1, limit));
      const items = await Promise.all(
        rows.map((row) =>
          this.mapCollection(row, {
            classificationId: pickString(row, ["classification_id", "library_id"]),
            context: "resume",
          }),
        ),
      );
      return items.filter((item): item is IMediaServerItem => !!item);
    } catch (e) {
      if (isUnsupportedError(e)) return undefined;
      throw e;
    }
  }

  public override async getFavoriteItems(limit = 48): Promise<IMediaServerItem[] | undefined> {
    try {
      const data = await this.request<unknown>("/zvideo/favorite/list", {
        start: 1,
        limit: Math.max(1, limit),
      });
      const rows = extractRows(data).slice(0, Math.max(1, limit));
      const items = await Promise.all(
        rows.map((row) =>
          this.mapCollection(row, {
            classificationId: pickString(row, ["classification_id", "library_id"]),
            favorite: true,
          }),
        ),
      );
      return items.filter((item): item is IMediaServerItem => !!item);
    } catch (e) {
      if (isUnsupportedError(e)) return undefined;
      throw e;
    }
  }

  public override async getSearchResult(
    keywords: string = "",
    options: IMediaServerSearchOptions = {},
  ): Promise<IMediaServerSearchResult> {
    const result: IMediaServerSearchResult<Record<string, any>> = {
      status: EResultParseStatus.unknownError,
      items: [],
    };

    options.startIndex = Math.max(0, options.startIndex ?? 0);
    options.limit = Math.max(1, options.limit ?? 50);
    const keyword = keywords.trim();

    try {
      let rows: Record<string, any>[];
      if (keyword) {
        const query = keyword.includes("|") ? keyword.split("|").pop()!.trim() : keyword;
        const data = await this.request<unknown>("/zvideo/search/local", {
          key_word: query,
          classification_id: "",
          system: 0,
        });
        rows = extractRows(data).slice(options.startIndex, options.startIndex + options.limit);
      } else {
        rows = await this.listCollections(options.startIndex, options.limit);
      }

      const mapped = await Promise.all(rows.filter(isCollectionRow).map((row) => this.mapCollection(row)));
      const deduped = new Map<string, IMediaServerItem>();
      for (const item of mapped) {
        if (item && !deduped.has(item.id!)) {
          deduped.set(item.id!, item);
        }
      }
      result.items = Array.from(deduped.values());
      result.options = options;
      result.status = EResultParseStatus.success;
    } catch (e) {
      if (e instanceof ZSpaceAuthError || (e instanceof AxiosError && [401, 403].includes(e.response?.status ?? 0))) {
        result.status = EResultParseStatus.needLogin;
      } else {
        result.status = EResultParseStatus.parseError;
      }
      result.errorMessage = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    }

    return result;
  }

  public override async getItemDetail(itemId: string): Promise<IMediaServerItem | undefined> {
    const { libraryId, collectionId } = splitItemId(itemId);
    if (!collectionId) return undefined;

    const libraries = libraryId
      ? [{ id: libraryId, name: libraryId, raw: {} } satisfies IZSpaceLibrary]
      : await this.getLibrariesRaw();
    const cachedBase = this.getCachedRaw(itemId);
    let lastError: unknown;

    for (const library of libraries) {
      const key = `${this.config.id}|${library.id}|${collectionId}`;
      const base = this.getCachedRaw(key) ?? cachedBase ?? {};
      try {
        const infoRaw = await this.request<unknown>("/zvideo/collection/v2/info", {
          classification_id: library.id,
          collection_id: collectionId,
          get_type: 0,
        });
        const merged: Record<string, any> = mergeCollectionInfo(base, extractCollectionInfo(infoRaw));
        merged.classification_id = library.id;
        merged.collection_id = collectionId;
        if (!isCollectionRow(merged)) continue;

        let videos: Record<string, any>[] = [];
        try {
          const videosRaw = await this.request<unknown>("/zvideo/collection/video", {
            classification_id: library.id,
            collection_id: collectionId,
          });
          videos = extractVideoList(videosRaw);
        } catch (e) {
          if (e instanceof ZSpaceAuthError) throw e;
          try {
            // 兼容只提供复数路由的极影视版本
            const videosRaw = await this.request<unknown>("/zvideo/collection/videos", {
              classification_id: library.id,
              collection_id: collectionId,
            });
            videos = extractVideoList(videosRaw);
          } catch (fallbackError) {
            if (fallbackError instanceof ZSpaceAuthError) throw fallbackError;
            // 文件列表只是补充信息，拿不到不影响详情展示
          }
        }
        if (videos.length === 0) videos = extractVideoList(merged);
        if (videos.length > 0) merged.video_list = videos;

        return await this.mapCollection(merged, { classificationId: library.id });
      } catch (e) {
        if (e instanceof ZSpaceAuthError) throw e;
        lastError = e;
      }
    }

    if (lastError) throw lastError;
    return undefined;
  }

  public override async getLibraryOverview(
    options: IMediaServerOverviewOptions = {},
  ): Promise<IMediaServerOverview | undefined> {
    const pageSize = Math.max(1, Math.min(options.pageSize ?? 200, 500));
    const maxItems = Math.max(pageSize, options.maxItems ?? 20000);
    const accumulator = createOverviewAccumulator();
    const libraries = await this.getLibrariesRaw();

    let scanned = 0;
    let truncated = false;

    for (const library of libraries) {
      let offset = 0;
      while (scanned < maxItems) {
        const size = Math.min(pageSize, maxItems - scanned);
        const rows = await this.fetchLibraryCollections(library.id, offset, size);
        if (rows.length === 0) break;

        const items = await Promise.all(
          rows.map((row) => this.mapCollection(row, { classificationId: library.id, withPoster: false })),
        );
        for (const item of items) {
          if (item) accumulator.add(item);
        }
        scanned += rows.length;
        offset += rows.length;

        if (rows.length < size) break;
        if (scanned >= maxItems) {
          truncated = true;
          break;
        }
      }
      if (truncated || scanned >= maxItems) break;
    }

    return accumulator.build(this.config.id!, truncated);
  }

  private getCachedRaw(key: string): Record<string, any> | undefined {
    return ZSpace.rawCache.get(key);
  }

  private setCachedRaw(key: string, raw: Record<string, any>): void {
    if (ZSpace.rawCache.size >= 1000) {
      const first = ZSpace.rawCache.keys().next().value as string | undefined;
      if (first) ZSpace.rawCache.delete(first);
    }
    ZSpace.rawCache.set(key, raw);
  }

  private async mapCollection(
    raw: Record<string, any>,
    options: {
      classificationId?: string;
      favorite?: boolean;
      context?: "search" | "resume";
      withPoster?: boolean;
    } = {},
  ): Promise<IMediaServerItem<Record<string, any>> | undefined> {
    raw = flattenCollection(raw);
    const collectionId = pickString(raw, ["collection_id", "cid", "id", "video_id"]);
    if (!collectionId) return undefined;
    const title = pickString(raw, [
      "title",
      "name",
      "collection_title",
      "series_title",
      "video_title",
      "original_title",
    ]);
    if (!title) return undefined;

    const libraryId =
      pickString(raw, ["classification_id", "library_id", "classificationId"]) ?? options.classificationId ?? "";
    const itemId = `${libraryId}|${collectionId}`;
    const cacheRawKey = `${this.config.id}|${itemId}`;
    this.setCachedRaw(cacheRawKey, raw);
    if (libraryId) this.setCachedRaw(`${this.config.id}|${libraryId}|${collectionId}`, raw);

    const type = mapItemType(raw);
    const season = firstNumber(raw, ["season", "season_number", "season_num"]);
    const duration = parseDuration(raw);
    const position = parsePosition(raw);
    const isSeen = truthyFlag(raw.is_seen ?? raw.seen ?? raw.watched ?? raw.is_watched ?? raw.played);
    const isFavorite =
      options.favorite || truthyFlag(raw.is_favorite ?? raw.is_fav ?? raw.favorite ?? raw.is_collect ?? raw.collected);
    let playedPercentage = parsePercentage(raw);
    if (playedPercentage === undefined && position !== undefined && duration) {
      playedPercentage = Math.min(100, Math.max(0, Math.round((position / duration) * 100)));
    }
    if (isSeen && options.context !== "resume") playedPercentage = 100;
    const isPlayed = options.context === "resume" ? (playedPercentage ?? 0) >= 100 : isSeen;

    const providerIds: Record<string, string> = {};
    const tmdbId = pickString(raw, ["tmdb_id", "tmdbid", "tmdbId", "tmdb"]);
    const imdbId = pickString(raw, ["imdb_id", "imdbid", "imdbId", "imdb"]);
    const doubanId = pickString(raw, ["douban_id", "doubanid", "doubanId", "douban", "dbid"]);
    if (tmdbId) providerIds.tmdb = tmdbId;
    if (imdbId) providerIds.imdb = imdbId;
    if (doubanId) providerIds.douban = doubanId;

    const episodeCount = firstNumber(raw, ["episode_count", "video_count", "child_count", "childCount", "episodes"]);
    const year = firstNumber(raw, ["release_year", "year", "production_year"]);
    const genres = stringList(raw.genres ?? raw.genre ?? raw.genres_name);
    const labels = stringList(raw.labels ?? raw.tags ?? raw.tag);
    const actors = peopleList(raw.actors ?? raw.cast, "Actor");
    const directors = peopleList(raw.directors ?? raw.director, "Director");
    const people = [...actors, ...directors].slice(0, 12);

    const item: IMediaServerItem<Record<string, any>> = {
      server: this.config.id!,
      id: itemId,
      name: title,
      url: this.webBaseUrl
        ? `${this.webBaseUrl}?collection_id=${encodeURIComponent(collectionId)}&classification_id=${encodeURIComponent(libraryId)}`
        : "",
      type,
      description:
        pickString(raw, ["overview", "description", "summary", "intro", "plot", "introduction", "storyline"]) ?? "",
      format: parseFormat(raw),
      size: parseSize(raw),
      duration,
      poster: options.withPoster === false ? "" : await this.resolvePoster(raw),
      tags: genres.map((name) => ({ name })),
      rating: parseRating(raw),
      mediaInfo: parseMediaInfo(raw),
      path: parsePath(raw),
      dateCreated: parseDateValue(raw.create_time ?? raw.add_time ?? raw.created_at ?? raw.scan_time),
      providerIds: Object.keys(providerIds).length > 0 ? providerIds : undefined,
      productionYear: year,
      premiereDate: parseDateValue(raw.release_date ?? raw.air_date ?? raw.first_air_date),
      officialRating: pickString(raw, ["official_rating", "certification", "rated"]),
      criticRating: firstNumber(raw, ["critic_rating"]),
      studios: stringList(raw.production_companies ?? raw.studios ?? raw.company),
      mediaSourceCount:
        firstNumber(raw, ["version_count", "media_source_count", "file_count"]) ??
        (isRecord(raw.file_list) ? firstNumber(raw.file_list, ["file_count"]) : undefined),
      childCount: episodeCount,
      recursiveItemCount: episodeCount,
      seriesName: pickString(raw, ["series_title", "series_name", "tv_title"]),
      parentIndexNumber: season && season > 0 ? season : undefined,
      isHd: truthyFlag(raw.is_hd ?? raw.hd),
      width: firstNumber(raw, ["width", "video_width"]),
      height: firstNumber(raw, ["height", "video_height"]),
      labels,
      taglines: stringList(raw.taglines ?? raw.tagline),
      people: people.length > 0 ? people : undefined,
      user: {
        IsFavorite: isFavorite,
        IsPlayed: isPlayed,
        playCount: firstNumber(raw, ["play_count", "playCount"]),
        playbackPosition: position,
        playedPercentage,
        lastPlayedDate: parseDateValue(
          raw.last_play_time ?? raw.last_played_at ?? raw.history?.last_play_time ?? raw.history?.last_played_at,
        ),
      },
      raw,
    };

    return item;
  }

  private async resolvePoster(raw: Record<string, any>): Promise<string> {
    const path = pickDeepString(raw, [
      "poster",
      "poster_url",
      "posterUrl",
      "poster_path",
      "cover",
      "cover_url",
      "coverUrl",
      "cover_path",
      "img",
      "image",
      "image_url",
      "pic",
      "thumb",
      "thumbnail",
      "backdrop",
      "backdrop_url",
    ]);
    if (!path) return "";

    const candidates = buildPosterCandidates(this.origin, path);
    if (candidates.length === 0) return "";
    const cacheKey = `${this.origin}|${path}`;
    const cached = ZSpace.posterUrlCache.get(cacheKey);
    if (cached) return cached;

    for (const candidate of candidates) {
      if (!candidate.startsWith(`${this.origin}/`)) {
        return candidate;
      }
      try {
        const session = await this.getSession();
        const parsed = new URL(candidate);
        const response = await axios.request<ArrayBuffer>({
          baseURL: this.origin,
          url: `${parsed.pathname}${parsed.search}`,
          method: "GET",
          responseType: "arraybuffer",
          timeout: this.config.timeout,
          withCredentials: true,
          params: {
            ...this.commonAuthParams,
            token: session.token,
            ...(session.nasId ? { nasid: session.nasId } : {}),
          },
        });
        const contentType = String(response.headers["content-type"] ?? "image/jpeg");
        if (/json|html|text\//i.test(contentType)) continue;
        if (!response.data || response.data.byteLength === 0) continue;
        const posterUrl = URL.createObjectURL(new Blob([response.data], { type: contentType }));
        this.setPosterCache(cacheKey, posterUrl);
        return posterUrl;
      } catch {
        // 尝试下一个候选地址
      }
    }

    return candidates[0];
  }

  private setPosterCache(cacheKey: string, posterUrl: string): void {
    ZSpace.posterUrlCache.set(cacheKey, posterUrl);
    if (ZSpace.posterUrlCache.size <= 300) return;
    const first = ZSpace.posterUrlCache.entries().next().value as [string, string] | undefined;
    if (!first) return;
    ZSpace.posterUrlCache.delete(first[0]);
    URL.revokeObjectURL(first[1]);
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function randomRnd(): string {
  return `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function pickString(source: Record<string, any> | undefined, keys: string[]): string | undefined {
  if (!source) return undefined;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function extractString(value: unknown, depth = 0): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = extractString(entry, depth + 1);
      if (found) return found;
    }
  } else if (isRecord(value) && depth < 3) {
    for (const key of ["url", "path", "file_path", "src", "poster", "cover", "image", "pic", "thumb"]) {
      const found = extractString(value[key], depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

function pickDeepString(source: Record<string, any>, keys: string[]): string | undefined {
  for (const key of keys) {
    const found = extractString(source[key]);
    if (found) return found;
  }
  return undefined;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(/,/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function firstNumber(source: Record<string, any>, keys: string[]): number | undefined {
  for (const key of keys) {
    const parsed = toNumber(source[key]);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function truthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) => {
        if (typeof entry === "string") return entry.trim();
        if (isRecord(entry)) return pickString(entry, ["name", "title"]) ?? "";
        return "";
      })
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(/[,，、/|]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return [];
}

function peopleList(value: unknown, type: string): NonNullable<IMediaServerItem["people"]> {
  if (!Array.isArray(value)) return [];
  const people: NonNullable<IMediaServerItem["people"]> = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) {
      people.push({ name: entry.trim(), type });
    } else if (isRecord(entry)) {
      const name = pickString(entry, ["name", "title"]);
      if (!name) continue;
      people.push({
        name,
        role: pickString(entry, ["role", "character", "job"]),
        type,
        id: pickString(entry, ["id", "person_id"]),
      });
    }
  }
  return people;
}

function parseDateValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  let ms: number;
  if (typeof value === "number") {
    ms = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      ms = numeric;
    } else {
      const parsed = new Date(trimmed.includes(" ") && !trimmed.includes("T") ? trimmed.replace(" ", "T") : trimmed);
      ms = parsed.getTime();
    }
  } else {
    return undefined;
  }
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  if (ms < 1e11) ms *= 1000; // 秒级时间戳
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function parseDuration(raw: Record<string, any>): number | undefined {
  const explicitSeconds = firstNumber(raw, [
    "video_duration_seconds",
    "duration_seconds",
    "play_duration_seconds",
    "run_time_seconds",
    "last_video_duration",
  ]);
  if (explicitSeconds !== undefined && explicitSeconds > 0) return explicitSeconds;

  let duration = firstNumber(raw, ["duration", "video_duration", "run_time", "runtime"]);
  const minutes = firstNumber(raw, ["mins"]);
  if ((duration === undefined || duration <= 0) && minutes !== undefined && minutes > 0) {
    duration = minutes * 60;
  }
  if (duration === undefined || duration <= 0) {
    for (const video of extractVideoList(raw)) {
      const videoDuration = firstNumber(video, ["duration", "video_duration"]);
      if (videoDuration !== undefined && videoDuration > 0) {
        duration = videoDuration;
        break;
      }
    }
  }
  if (duration === undefined) return undefined;
  if (duration <= 0) return undefined;
  if (duration > 604800) duration = duration / 1000; // 毫秒兜底
  return duration;
}

function parsePosition(raw: Record<string, any>): number | undefined {
  const history = isRecord(raw.history) ? raw.history : isRecord(raw.history_info) ? raw.history_info : undefined;
  const fromHistory = history
    ? firstNumber(history, ["play_duration", "sec", "position", "play_progress", "play_time"])
    : undefined;
  const position = firstNumber(raw, ["sec", "play_progress", "play_duration", "position", "progress"]);
  const value = position ?? fromHistory;
  return value !== undefined && value > 0 ? value : undefined;
}

function parsePercentage(raw: Record<string, any>): number | undefined {
  const percent = firstNumber(raw, ["played_percentage", "progress_percent", "play_percent", "progress"]);
  if (percent === undefined) return undefined;
  if (percent > 0 && percent <= 1 && raw.progress !== undefined) return Math.round(percent * 100);
  return Math.min(100, Math.max(0, Math.round(percent)));
}

function parseRating(raw: Record<string, any>): number | "-" {
  const rating = firstNumber(raw, ["score", "rating", "vote_average", "community_rating", "tmdb_score"]);
  return rating !== undefined && rating > 0 ? rating : "-";
}

function parseSize(raw: Record<string, any>): number | undefined {
  const direct = firstNumber(raw, ["size", "file_size", "total_size", "video_size", "storage_size"]);
  if (direct !== undefined && direct > 0) return direct;
  const videos = extractVideoList(raw);
  if (videos.length === 0) return undefined;
  const total = videos.reduce((sum, video) => sum + (firstNumber(video, ["size", "file_size"]) ?? 0), 0);
  return total > 0 ? total : undefined;
}

function parsePath(raw: Record<string, any>): string | undefined {
  const path = pickString(raw, ["file_path", "play_file_path", "path", "video_path", "dir_path", "first_file_path"]);
  if (path) return path;
  const videos = extractVideoList(raw);
  for (const video of videos) {
    const videoPath = pickString(video, ["file_path", "path", "video_path"]);
    if (videoPath) return videoPath;
  }
  return undefined;
}

function parseFormat(raw: Record<string, any>): string | undefined {
  const direct = pickString(raw, ["container", "format", "video_format", "file_ext"]);
  if (direct) return direct.replace(/^\./, "").toLowerCase();
  const path = parsePath(raw) ?? pickString(raw, ["file_name", "play_file_name"]);
  const matched = path?.match(/\.([a-z0-9]{2,5})(?:[?#].*)?$/i);
  return matched ? matched[1].toLowerCase() : undefined;
}

function parseMediaInfo(raw: Record<string, any>): IMediaServerItem["mediaInfo"] {
  const width = firstNumber(raw, ["width", "video_width"]);
  const height = firstNumber(raw, ["height", "video_height"]);
  const resolution =
    pickString(raw, ["resolution", "video_resolution", "quality"]) ??
    (width || height ? getResolutionLabel(width, height) : undefined);
  const codec = pickString(raw, ["video_codec", "vcodec", "codec"]);
  const videoRange = pickString(raw, ["video_range", "dynamic_range", "hdr"]);
  const bitrate = firstNumber(raw, ["bitrate", "video_bitrate"]);
  const frameRate = firstNumber(raw, ["frame_rate", "fps"]);
  if (!resolution && !codec && !videoRange && !bitrate && !frameRate) return undefined;
  return { video: { width, height, resolution, codec, videoRange, bitrate, frameRate } };
}

function mapItemType(raw: Record<string, any>): string {
  if (Number(raw.extend_type) === 7) return "Series";
  const rawType = raw.type;
  const numeric = toNumber(rawType);
  if (numeric === 100) return "Movie";
  if (numeric === 200) return "Series";
  if (numeric === 7) return "Series";
  const text = String(rawType ?? raw.type_name ?? raw.media_type ?? "").toLowerCase();
  if (/movie|film|电影/.test(text)) return "Movie";
  if (/tv|series|剧/.test(text)) return "Series";
  if (truthyFlag(raw.is_series) || raw.season !== undefined) return "Series";
  return "Video";
}

function isCollectionRow(row: Record<string, any>): boolean {
  row = flattenCollection(row);
  if (!pickString(row, ["title", "name", "collection_title", "video_title", "original_title"])) return false;
  if (!pickString(row, ["collection_id", "cid", "id", "video_id"])) return false;
  return true;
}

/** 部分接口把影片信息包在 collection / video 子对象里，这里把子对象字段作为兜底平铺出来（外层优先） */
function flattenCollection(row: Record<string, any>): Record<string, any> {
  const nested = [row.collection, row.video].filter(isRecord);
  if (nested.length === 0) return row;
  return Object.assign({}, ...nested, row);
}

function splitItemId(itemId: string): { libraryId: string; collectionId: string } {
  const separator = itemId.indexOf("|");
  if (separator < 0) return { libraryId: "", collectionId: itemId };
  return { libraryId: itemId.slice(0, separator), collectionId: itemId.slice(separator + 1) };
}

function extractRows(value: unknown, depth = 0): Record<string, any>[] {
  if (depth > 4) return [];
  if (Array.isArray(value)) return value.filter(isRecord);
  if (!isRecord(value)) return [];
  for (const key of [
    "list",
    "rows",
    "items",
    "collections",
    "collection_list",
    "records",
    "videos",
    "play_list",
    "video_list",
    "data",
    "result",
  ]) {
    if (key in value) {
      const rows = extractRows(value[key], depth + 1);
      if (rows.length > 0) return rows;
    }
  }
  return [];
}

function extractCollectionInfo(value: unknown): Record<string, any> {
  const merged: Record<string, any> = {};
  const visit = (entry: unknown, depth = 0) => {
    if (!isRecord(entry) || depth > 2) return;
    Object.assign(merged, entry);
    for (const key of ["collection", "info", "detail", "data", "result"]) {
      if (isRecord(entry[key])) visit(entry[key], depth + 1);
    }
  };
  visit(value);
  return merged;
}

function hasDisplayValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
}

/** 详情响应里大量字段为空串，合并时只用非空值覆盖列表里的已有信息 */
function mergeCollectionInfo(base: Record<string, any>, override: Record<string, any>): Record<string, any> {
  const merged: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (hasDisplayValue(value) || !(key in merged)) {
      merged[key] = value;
    }
  }
  return merged;
}

function expandVideoRows(rows: Record<string, any>[]): Record<string, any>[] {
  const expanded: Record<string, any>[] = [];
  for (const row of rows) {
    if (Array.isArray(row.version_list) && row.version_list.length > 0) {
      expanded.push(...row.version_list.filter(isRecord));
    } else {
      expanded.push(row);
    }
  }
  return expanded;
}

function extractVideoList(value: unknown, depth = 0): Record<string, any>[] {
  if (Array.isArray(value)) return expandVideoRows(value.filter(isRecord));
  if (!isRecord(value) || depth > 3) return [];
  for (const key of ["video_list", "videos", "list", "items", "data"]) {
    const rows = extractVideoList(value[key], depth + 1);
    if (rows.length > 0) return rows;
  }
  return [];
}

function isUnsupportedError(error: unknown): boolean {
  if (!(error instanceof ZSpaceApiError)) return false;
  return /404|不存在|not\s*found|unsupported/i.test(`${error.code} ${error.message}`);
}

function buildPosterCandidates(origin: string, path: string): string[] {
  if (/^(?:https?:)?\/\//i.test(path) || /^(?:data|blob):/i.test(path)) {
    return [path.startsWith("//") ? `https:${path}` : path];
  }
  const candidates: string[] = [];
  const add = (value: string) => {
    if (!candidates.includes(value)) candidates.push(value);
  };
  const clean = path.replace(/^\/+/, "");
  if (path.startsWith("/")) add(`${origin}${path}`);
  else add(`${origin}/${clean}`);

  const hasExtension = /\.(?:jpe?g|png|webp|gif|avif|bmp)(?:[?#].*)?$/i.test(path);
  if (!/zvideo_static/i.test(path)) {
    add(`${origin}/zvideo_static/${clean}`);
    if (!hasExtension) {
      add(`${origin}/zvideo_static/${clean}_cover.jpg`);
      add(`${origin}/zvideo_static/${clean}_cover.png`);
    }
  }
  return candidates.slice(0, 5);
}

/**
 * 地址归一化：极空间 NAS 默认 HTTP 5055 / HTTPS 5050。
 * 如果用户只填写了主机名或带了路径（如 /home/），在缺少端口时补默认端口并只保留 origin。
 */
export function normalizeZSpaceAddress(address?: string): string {
  let raw = (address ?? "").trim();
  if (!raw) return "";
  const hasScheme = /^https?:\/\//i.test(raw);
  if (!hasScheme) {
    raw = `http://${raw}`;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw.replace(/\/+$/, "");
  }
  if (!hasScheme) {
    const authority = raw.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/, 1)[0];
    const hasExplicitPort = /:\d+$/.test(authority) || /^\[[^\]]+\]:\d+$/.test(authority);
    if (!hasExplicitPort && !url.port) {
      url.port = "5055";
    }
  }
  return url.origin;
}

/** 解析 DER TLV（短格式 / 长格式长度） */
function readTlv(bytes: Uint8Array, offset: number): { tag: number; valueStart: number; end: number } {
  if (offset + 2 > bytes.length) throw new Error("RSA 公钥 DER 数据不完整");
  const tag = bytes[offset];
  let length = bytes[offset + 1];
  let headerLength = 2;
  if (length & 0x80) {
    const sizeBytes = length & 0x7f;
    if (sizeBytes === 0 || sizeBytes > 4 || offset + 2 + sizeBytes > bytes.length) {
      throw new Error("RSA 公钥 DER 长度字段非法");
    }
    length = 0;
    for (let i = 0; i < sizeBytes; i++) {
      length = length * 256 + bytes[offset + 2 + i];
    }
    headerLength = 2 + sizeBytes;
  }
  const valueStart = offset + headerLength;
  const end = valueStart + length;
  if (end > bytes.length) throw new Error("RSA 公钥 DER 数据越界");
  return { tag, valueStart, end };
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return BigInt(`0x${hex || "0"}`);
}

function bigIntToBytes(value: bigint, length: number): Uint8Array {
  const hex = value.toString(16).padStart(length * 2, "0");
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  let current = base % modulus;
  let exp = exponent;
  while (exp > 0n) {
    if (exp & 1n) result = (result * current) % modulus;
    current = (current * current) % modulus;
    exp >>= 1n;
  }
  return result;
}

function parseRsaPublicKey(publicKey: string): { n: bigint; e: bigint; size: number } {
  const base64 = publicKey.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const binary = atob(base64);
  const der = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) der[i] = binary.charCodeAt(i);

  const outer = readTlv(der, 0);
  const first = readTlv(der, outer.valueStart);
  let modulusTlv: { tag: number; valueStart: number; end: number };
  let exponentTlv: { tag: number; valueStart: number; end: number };

  if (first.tag === 0x30) {
    // SubjectPublicKeyInfo: SEQUENCE { AlgorithmIdentifier, BIT STRING { RSAPublicKey } }
    const bitString = readTlv(der, first.end);
    if (bitString.tag !== 0x03) throw new Error("RSA 公钥格式无效");
    const rsaKey = readTlv(der, bitString.valueStart + 1);
    modulusTlv = readTlv(der, rsaKey.valueStart);
    exponentTlv = readTlv(der, modulusTlv.end);
  } else if (first.tag === 0x02) {
    // PKCS#1 RSAPublicKey: SEQUENCE { modulus, exponent }
    modulusTlv = first;
    exponentTlv = readTlv(der, first.end);
  } else {
    throw new Error("RSA 公钥格式无效");
  }

  if (modulusTlv.tag !== 0x02 || exponentTlv.tag !== 0x02) throw new Error("RSA 公钥缺少模数或指数");
  let modulusBytes = der.subarray(modulusTlv.valueStart, modulusTlv.end);
  while (modulusBytes.length > 1 && modulusBytes[0] === 0) modulusBytes = modulusBytes.subarray(1);
  const exponentBytes = der.subarray(exponentTlv.valueStart, exponentTlv.end);
  const n = bytesToBigInt(modulusBytes);
  const e = bytesToBigInt(exponentBytes);
  if (n <= 0n || e <= 0n) throw new Error("RSA 公钥数值无效");
  return { n, e, size: modulusBytes.length };
}

/**
 * RSAES-PKCS1-v1_5 公钥加密（极空间 /auth/login 使用），返回 Base64。
 * 浏览器 Web Crypto 只提供 RSA-OAEP，这里用公钥参数直接做模幂运算。
 */
export function rsaEncryptPkcs1v15(plainText: string, publicKey: string): string {
  const { n, e, size } = parseRsaPublicKey(publicKey);
  const message = utf8ToBytes(plainText);
  if (message.length > size - 11) {
    throw new Error("待加密内容超过 RSA 公钥长度限制");
  }

  const paddingLength = size - message.length - 3;
  const padding = new Uint8Array(paddingLength);
  let filled = 0;
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error("当前环境不支持安全随机数，无法加密极空间登录密码");
  }
  while (filled < paddingLength) {
    const random = cryptoObj.getRandomValues(new Uint8Array(Math.min(paddingLength - filled + 16, 64)));
    for (const byte of random) {
      if (byte === 0 || filled >= paddingLength) continue;
      padding[filled++] = byte;
    }
  }

  const encoded = new Uint8Array(size);
  encoded[0] = 0x00;
  encoded[1] = 0x02;
  encoded.set(padding, 2);
  encoded[2 + paddingLength] = 0x00;
  encoded.set(message, 3 + paddingLength);

  const cipher = modPow(bytesToBigInt(encoded), e, n);
  const cipherBytes = bigIntToBytes(cipher, size);
  let binary = "";
  for (const byte of cipherBytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

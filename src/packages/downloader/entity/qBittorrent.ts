/**
 * @see https://github.com/qbittorrent/qBittorrent/wiki/Web-API-Documentation
 *
 * 注意，因为使用大驼峰命名的形式，所以qBittorrent在各变量命名中均写成 QBittorrent
 */
import {
  AbstractBittorrentClient,
  CAddTorrentOptions,
  CustomPathDescription,
  CTorrent,
  TorrentClientConfig,
  TorrentClientMetaData,
  CTorrentState,
  TorrentClientStatus,
  CAddTorrentResult,
  TorrentQueueDirection,
  TorrentSpeedLimit,
  CTorrentFile,
  CTorrentFileSelection,
  CTorrentPeer,
  CTorrentTracker,
  CTrackerState,
  TorrentFilePriority,
} from "../types";
import { isAxiosError, AxiosError, AxiosRequestConfig, AxiosResponse } from "axios";
import parseTorrent from "parse-torrent";
import urlJoin from "url-join";
import { axios, getRemoteTorrentFile } from "../utils";
import { merge } from "es-toolkit";
import { DownloadError } from "../errors";

/**
 * 定义一个 前缀，用于标识 qBittorrent 的分类
 * 如果用户传入的 savePath 中包含了这个前缀，则认为是 qBittorrent 的分类
 * 则设置 autoTMM = true & category = savePath.replace(category_prefix, "")
 */
const category_prefix = "category:";

export const clientConfig: TorrentClientConfig = {
  type: "qBittorrent",
  name: "qBittorrent",
  address: "http://localhost:9091/",
  username: "",
  password: "",
  timeout: 60 * 1e3,
};

// noinspection JSUnusedGlobalSymbols
export const clientMetaData: TorrentClientMetaData = {
  description: "qBittorrent是一个跨平台的自由BitTorrent客户端，其图形用户界面是由Qt所写成的。",
  warning: [
    "当前仅支持 qBittorrent v4.1+",
    "如果你使用的 qBittorrent 版本大于 5.2.0，可以使用 API Key 形式连接，此时请直接留空用户名，在密码栏输入 API key。",
    "如不便禁用 qBittorrent 的『启用跨站请求伪造(CSRF)保护』功能，可在下方开启『绕过 CSRF 保护』选项",
    "注意：由于 qBittorrent 验证机制限制，第一次测试连接成功后，后续测试无论密码正确与否都会提示成功。",
  ],
  feature: {
    CustomPath: {
      allowed: true,
      description:
        CustomPathDescription +
        `（ qBittorrent 额外支持以 "${category_prefix}" 前缀的分类作为下载目录，当使用该前缀时，请在 qBittorrent 中预设分类信息。）`,
    },
    DefaultAutoStart: {
      allowed: true,
    },
    Recheck: {
      allowed: true,
    },
    Queue: {
      allowed: true,
    },
    SpeedLimit: {
      allowed: true,
    },
    Label: {
      allowed: true,
    },
    BypassCSRF: {
      allowed: true,
    },
    FileList: {
      allowed: true,
    },
    FilePriority: {
      allowed: true,
    },
    PeerList: {
      allowed: true,
    },
    TrackerList: {
      allowed: true,
    },
    TrackerManage: {
      allowed: true,
    },
  },
  advanceAddTorrentOptions: [
    {
      name: "自动管理模式",
      key: "autoTMM",
      type: "boolean",
      defaultValue: false,
      description: `当使用 "${category_prefix}" 前缀的分类作为下载目录，会自动启用`,
    },
    { name: "跳过哈希校验", key: "skip_checking", type: "boolean", defaultValue: false },
    { name: "顺序下载", key: "sequentialDownload", type: "boolean", defaultValue: false },
    { name: "先下载首尾文件块", key: "firstLastPiecePrio", type: "boolean", defaultValue: false },
  ],
} as const;

const QBittorrentAdvanceAddTorrentOptionsBooleanKey = clientMetaData
  .advanceAddTorrentOptions!.filter((x) => x.type === "boolean")
  .map((x) => x.key) as ["autoTMM", "skip_checking", "sequentialDownload", "firstLastPiecePrio"];
type TQBittorrentAdvanceAddTorrentOptionsBooleanKey = (typeof QBittorrentAdvanceAddTorrentOptionsBooleanKey)[number];
type TQBittorrentAdvanceAddTorrentOptionsKey = TQBittorrentAdvanceAddTorrentOptionsBooleanKey | string;

enum QbittorrentTorrentState {
  Error = "error", // Some error occurred, applies to paused torrents
  PausedUP = "pausedUP", // Torrent is paused and has finished downloading
  PausedDL = "pausedDL", // Torrent is paused and has NOT finished downloading
  QueuedUP = "queuedUP", // Queuing is enabled and torrent is queued for upload
  QueuedDL = "queuedDL", // Queuing is enabled and torrent is queued for download
  Uploading = "uploading", // Torrent is being seeded and data is being transferred
  StalledUP = "stalledUP", // Torrent is being seeded, but no connection were made
  CheckingUP = "checkingUP", // Torrent has finished downloading and is being checked; this status also applies to preallocation (if enabled) and checking resume data on qBt startup
  CheckingDL = "checkingDL", // Same as checkingUP, but torrent has NOT finished downloading
  Downloading = "downloading", // Torrent is being downloaded and data is being transferred
  StalledDL = "stalledDL", // Torrent is being downloaded, but no connection were made
  ForcedDL = "forcedDL", // Torrent is forced to downloading to ignore queue limit
  ForcedUP = "forcedUP", // Torrent is forced to uploading and ignore queue limit
  MetaDL = "metaDL", // Torrent has just started downloading and is fetching metadata
  Allocating = "allocating", // Torrent is allocating disk space for download
  QueuedForChecking = "queuedForChecking",
  CheckingResumeData = "checkingResumeData", // Checking resume data on qBt startup
  Moving = "moving", // Torrent is moving to another location
  Unknown = "unknown", // Unknown status
  MissingFiles = "missingFiles", // Torrent data files is missing
}

interface rawTorrent {
  name: string; // Torrent name
  hash: string;
  magnet_uri: string;
  added_on: number; // datetime in seconds
  size: number; // Torrent size
  progress: number; // Torrent progress
  dlspeed: number; // Torrent download speed (bytes/s)
  upspeed: number; // Torrent upload speed (bytes/s)
  priority: number; // Torrent priority (-1 if queuing is disabled)
  num_seeds: number; // Torrent seeds connected to
  num_complete: number; // Torrent seeds in the swarm
  num_leechs: number; // Torrent leechers connected to
  num_incomplete: number; // Torrent leechers in the swarm
  ratio: number; // Torrent share ratio
  eta: number; // Torrent ETA
  state: QbittorrentTorrentState; // Torrent state
  seq_dl: boolean; // Torrent sequential download state
  f_l_piece_prio: boolean; // Torrent first last piece priority state
  completion_on: number; // Torrent copletion datetime in seconds
  tracker: string; // Torrent tracker
  /**
   * 是否为私有种子（qBittorrent v5.0.0+ 才提供）
   * 注意：官方文档中写作 isPrivate，但实际返回的键为 private，此处两者都兼容
   * refs: https://github.com/qbittorrent/qBittorrent/issues/22113
   */
  isPrivate?: boolean;
  private?: boolean;
  dl_limit: number; // Torrent download limit
  up_limit: number; // Torrent upload limit
  downloaded: number; // Amount of data downloaded
  uploaded: number; // Amount of data uploaded
  downloaded_session: number; // Amount of data downloaded since program open
  uploaded_session: number; // Amount of data uploaded since program open
  amount_left: number; // Amount of data left to download
  save_path: string; // Torrent save path
  completed: number; // Amount of data completed
  max_ratio: number; // Upload max share ratio
  max_seeding_time: number; // Upload max seeding time
  ratio_limit: number; // Upload share ratio limit
  seeding_time_limit: number; // Upload seeding time limit
  seen_complete: number; // Indicates the time when the torrent was last seen complete/whole
  last_activity: number; // Last time when a chunk was downloaded/uploaded
  total_size: number; // Size including unwanted data

  time_active: number;

  category: string; // Category name
}

interface QbittorrentTorrent extends CTorrent<rawTorrent> {
  id: string;
}

/**
 * 从种子列表项中提取 tracker 地址：
 * qBittorrent 的 /torrents/info 提供了当前生效的 tracker（tracker）以及原始 magnet_uri（其中的 tr 参数），
 * 用于在不额外请求 /torrents/trackers 的情况下识别种子所属站点（见 MyClient 页面）
 */
function extractTrackerUrls(rawTorrent: rawTorrent): string[] | undefined {
  const urls = new Set<string>();
  if (rawTorrent.tracker) {
    urls.add(rawTorrent.tracker);
  }
  if (typeof rawTorrent.magnet_uri === "string" && rawTorrent.magnet_uri.includes("?")) {
    const params = new URLSearchParams(rawTorrent.magnet_uri.split("?")[1] ?? "");
    for (const trackerUrl of params.getAll("tr")) {
      if (trackerUrl) urls.add(trackerUrl);
    }
  }
  return urls.size > 0 ? [...urls] : undefined;
}

/**
 * 从种子列表项中提取是否为私有种子（qBittorrent v5.0.0+ 提供，qBittorrent 4.x 下为 undefined）
 */
function extractIsPrivate(rawTorrent: rawTorrent): boolean | undefined {
  const isPrivate = rawTorrent.isPrivate ?? rawTorrent.private;
  return typeof isPrivate === "boolean" ? isPrivate : undefined;
}

// refs: https://github.com/qbittorrent/qBittorrent/pull/23202/changes
interface QBittorrentAddTorrentResponse {
  added_torrent_ids?: string[];
  failure_count?: number;
  pending_count?: number;
  success_count?: number;
}

interface rawSyncMaindata {
  rid: number;
  full_update?: boolean;
  torrents?: Record<string, rawTorrent>;
  torrents_removed?: string[];
  categories?: Record<string, { name: string; savePath: string }>;
  categories_removed?: string[];
  tags?: string[];
  tags_removed?: string[];
  server_state?: Record<string, string | number | boolean>;
}

const convertMaps: [string, keyof TorrentClientStatus][] = [
  ["dl_info_data", "dlData"],
  ["dl_info_speed", "dlSpeed"],
  ["up_info_data", "upData"],
  ["up_info_speed", "upSpeed"],
];

// qBittorrent 文件优先级: 0=skip, 1=normal, 6=high, 7=maximum
function mapQBittorrentFilePriority(priority: number): TorrentFilePriority {
  switch (priority) {
    case 0:
      return "skip";
    case 6:
      return "high";
    case 7:
      return "highest";
    case 1:
    default:
      return "normal";
  }
}

function mapTorrentFilePriorityToQBittorrent(priority: TorrentFilePriority): number {
  switch (priority) {
    case "skip":
      return 0;
    case "high":
      return 6;
    case "highest":
      return 7;
    case "low":
    case "normal":
    default:
      return 1;
  }
}

// qBittorrent tracker status: 0=disabled, 1=notContacted, 2=working, 3=updating, 4=error
function mapQbittorrentTrackerState(status: number): CTrackerState {
  switch (status) {
    case 0:
      return CTrackerState.disabled;
    case 2:
      return CTrackerState.working;
    case 3:
      return CTrackerState.updating;
    case 4:
      return CTrackerState.error;
    case 1:
    default:
      return CTrackerState.unknown;
  }
}

function normalizePieces(pieces: string | string[], joinBy: string = "|"): string {
  if (Array.isArray(pieces)) {
    return pieces.join(joinBy);
  }
  return pieces;
}

// noinspection JSUnusedGlobalSymbols
export default class QBittorrent extends AbstractBittorrentClient<TorrentClientConfig> {
  readonly version = "v0.1.0";

  isLogin: boolean | null = null;
  private loginPromise: Promise<void> | null = null;
  private loginGeneration = 0;
  private lastLoginError: DownloadError | null = null;
  private pendingAdds = new Map<string, Promise<CAddTorrentResult>>();
  private syncData: rawSyncMaindata = { rid: 0 };
  private lastSyncTimestamp: number = 0;
  private webApiVersion: string | null = null;

  constructor(options: Partial<TorrentClientConfig> = {}) {
    super({ ...clientConfig, ...options });
  }

  get isApiKeyAuth(): boolean {
    return !this.config.username && this.config.password.startsWith("qbt_");
  }

  // 是否启用「绕过 CSRF 保护」：请求时通过 DNR 移除 Origin 头
  private get bypassCSRF(): boolean {
    return this.config.feature?.BypassCSRF === true;
  }

  async ping(): Promise<boolean> {
    try {
      if (this.isApiKeyAuth) {
        const { data: version } = await this.request<string>("/app/version");
        this.isLogin = !!version;
      } else {
        await this.authenticate();
      }

      return this.isLogin === true;
    } catch {
      this.isLogin = false;
      return false;
    }
  }

  protected async getClientVersionFromRemote(): Promise<string> {
    const { data: version } = await this.request<string>("/app/version");
    const { data: webApiVersion } = await this.request<string>("/app/webapiVersion");
    this.webApiVersion = webApiVersion;
    return `${version} (${webApiVersion})`;
  }

  // Returns true when the connected qBittorrent WebAPI version is at least major.minor.
  // qBittorrent 5.0.0 ships WebAPI 2.11.0 which renamed pause→stop and resume→start.
  private async isApiVersionAtLeast(major: number, minor: number): Promise<boolean> {
    if (this.webApiVersion === null) {
      const { data: webApiVersion } = await this.request<string>("/app/webapiVersion");
      this.webApiVersion = webApiVersion;
    }
    const parts = this.webApiVersion.split(".");
    const remoteMajor = parseInt(parts[0] ?? "0", 10);
    const remoteMinor = parseInt(parts[1] ?? "0", 10);
    if (isNaN(remoteMajor) || isNaN(remoteMinor)) {
      return false;
    }
    return remoteMajor > major || (remoteMajor === major && remoteMinor >= minor);
  }

  override async getClientStatus(): Promise<TorrentClientStatus> {
    const retStatus: TorrentClientStatus = await super.getClientStatus();
    const { server_state } = await this.getSyncData();

    for (const [key, convertKey] of convertMaps) {
      if (server_state?.[key]) {
        retStatus[convertKey] = Number(server_state[key]);
      }
    }

    return retStatus as TorrentClientStatus;
  }

  override async getClientFreeSpace(): Promise<number> {
    const syncData = await this.getSyncData();
    return syncData.server_state?.["free_space_on_disk"] as number;
  }

  // Cookie 会话会过期；authenticate 合并并发登录，request 负责有限重试。
  async login(): Promise<AxiosResponse> {
    const form = new FormData();
    form.append("username", this.config.username);
    form.append("password", this.config.password);

    return await axios.post(urlJoin(this.config.address, "/api/v2", "/auth/login"), form, {
      timeout: this.config.timeout,
      withCredentials: true,
      ...(this.bypassCSRF ? { headers: { origin: "" } } : {}),
    });
  }

  private async authenticate(): Promise<void> {
    if (!this.loginPromise) {
      // Count attempts, including failed refreshes, so late errors join the same attempt.
      this.loginGeneration++;
      this.lastLoginError = null;
      this.loginPromise = (async () => {
        this.isLogin = false;
        try {
          const pong = await this.login();
          // qBittorrent 5.2+ uses 204; older versions return "Ok.".
          if (pong.data !== "Ok." && pong.status !== 204) {
            throw new DownloadError("downloader_auth", undefined, pong.config, "auth_rejected");
          }
          this.isLogin = true;
        } catch (error) {
          this.lastLoginError =
            error instanceof DownloadError
              ? error
              : new DownloadError("downloader_auth", error, {
                  url: urlJoin(this.config.address, "/api/v2/auth/login"),
                  method: "POST",
                });
          throw this.lastLoginError;
        }
      })().finally(() => {
        this.loginPromise = null;
      });
    }
    await this.loginPromise;
  }

  private async request<T>(path: string, config: AxiosRequestConfig = {}): Promise<AxiosResponse<T>> {
    if (!this.isApiKeyAuth && (!this.isLogin || this.loginPromise)) {
      await this.authenticate();
    }

    if (config.method?.toLowerCase() === "post") {
      config.headers = {
        ...config.headers,
        "content-type": "application/x-www-form-urlencoded",
      };
    }

    if (this.isApiKeyAuth) {
      config.headers = {
        ...config.headers,
        Authorization: `Bearer ${this.config.password}`,
      };
    }

    if (this.bypassCSRF) {
      config.headers = {
        ...config.headers,
        origin: "", // 空字符串哨兵：replaceUnsafeHeader 拦截器会将其转为移除 Origin 头
      };
    }

    const requestConfig: AxiosRequestConfig = {
      baseURL: this.config.address,
      url: urlJoin("/api/v2", path),
      timeout: this.config.timeout,
      withCredentials: true,
      ...config,
    };
    const generation = this.loginGeneration;
    const isAuthError = (error: unknown) => isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0);
    try {
      return await axios.request<T>(requestConfig);
    } catch (error) {
      if (this.isApiKeyAuth || !isAuthError(error)) {
        throw new DownloadError("downloader_request", error, requestConfig);
      }
      // An older request may fail after another request has already refreshed the session.
      if (generation === this.loginGeneration) {
        this.isLogin = false;
        await this.authenticate();
      } else if (this.loginPromise) {
        await this.loginPromise;
      } else if (!this.isLogin) {
        // A refresh already failed for this wave. A new operation may try again.
        throw this.lastLoginError ?? new DownloadError("downloader_auth", undefined, requestConfig, "auth_rejected");
      }
      const retryGeneration = this.loginGeneration;
      try {
        return await axios.request<T>(requestConfig);
      } catch (retryError) {
        if (isAuthError(retryError) && retryGeneration === this.loginGeneration) this.isLogin = false;
        throw new DownloadError("downloader_request", retryError, requestConfig);
      }
    }
  }

  private async getSyncData(fullSync: boolean = false) {
    if (Date.now() > this.lastSyncTimestamp + 15e3) {
      const { data } = await this.request<rawSyncMaindata>("/sync/maindata", {
        params: { rid: fullSync ? 0 : this.syncData.rid },
      });

      this.lastSyncTimestamp = Date.now();
      this.syncData = data.full_update ? data : merge(this.syncData, data);

      if (this.syncData.torrents && this.syncData.torrents_removed) {
        this.syncData.torrents_removed.forEach((hash) => delete this.syncData.torrents![hash]);
        delete this.syncData.torrents_removed;
      }

      if (this.syncData.categories && this.syncData.categories_removed) {
        this.syncData.categories_removed.forEach((cat) => delete this.syncData.categories![cat]);
        delete this.syncData.categories_removed;
      }

      if (this.syncData.tags && this.syncData.tags_removed) {
        this.syncData.tags_removed.forEach((removeTag) => {
          const tagIndex = this.syncData.tags!.findIndex((tag) => {
            return tag === removeTag;
          });
          if (tagIndex !== -1) {
            this.syncData.tags!.splice(tagIndex, 1);
          }
        });
        delete this.syncData.tags_removed;
      }
    }

    return this.syncData;
  }

  async addTorrent(url: string, options: Partial<CAddTorrentOptions> = {}): Promise<CAddTorrentResult> {
    let infoHash: string | undefined;

    const formData = new FormData();

    // 处理链接
    if (url.startsWith("magnet:") || !options.localDownload) {
      formData.append("urls", url);
      if (url.startsWith("magnet:")) {
        // parse-torrent normalizes both hexadecimal and base32 v1 magnets.
        try {
          infoHash = (await parseTorrent(url)).infoHash;
        } catch {
          /* Let the client validate unsupported magnets. */
        }
      }
    } else {
      const torrent = await getRemoteTorrentFile({
        url,
        ...options.localDownloadOption,
      });

      formData.append("torrents", torrent.metadata.blob(), torrent.name);
      infoHash = torrent.info.infoHash;
    }

    if (!infoHash) return this.submitTorrent(formData, options);
    const hash = infoHash.toLowerCase();
    while (this.pendingAdds.has(hash)) {
      const previous = await this.pendingAdds.get(hash)!.catch(() => undefined);
      if (previous?.success) return { ...previous, id: previous.id ?? hash, alreadyExists: true };
      // Failed submissions do not prevent another caller from trying its own options.
    }
    const pending = this.submitTorrent(formData, options, hash);
    this.pendingAdds.set(hash, pending);
    try {
      return await pending;
    } finally {
      if (this.pendingAdds.get(hash) === pending) this.pendingAdds.delete(hash);
    }
  }

  private async submitTorrent(
    formData: FormData,
    options: Partial<CAddTorrentOptions>,
    infoHash?: string,
  ): Promise<CAddTorrentResult> {
    const addResult = { success: false } as CAddTorrentResult;
    const advanceAddTorrentOptions = { ...options.advanceAddTorrentOptions } as Record<
      TQBittorrentAdvanceAddTorrentOptionsKey,
      any
    >;
    const invalidResponse = (stage: "downloader_request" | "downloader_add", response: AxiosResponse) =>
      new DownloadError(
        stage,
        new AxiosError("Invalid response", "ERR_BAD_RESPONSE", response.config, undefined, response),
        response.config,
        "invalid_response",
      );
    const isInfoHash = (value: unknown): value is string =>
      typeof value === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value);

    const findExisting = async (): Promise<CAddTorrentResult | undefined> => {
      if (!infoHash) return;
      const hash = infoHash.toLowerCase();
      // Use a fresh hash-filtered query; the sync cache can be stale after another add.
      const response = await this.request<Array<{ hash: string; infohash_v1?: string; infohash_v2?: string }>>(
        "/torrents/info",
        { params: { hashes: hash } },
      );
      const { data } = response;
      if (
        !Array.isArray(data) ||
        !data.every(
          (torrent) =>
            torrent &&
            isInfoHash(torrent.hash) &&
            [torrent.infohash_v1, torrent.infohash_v2].every(
              (value) => value === undefined || value === "" || isInfoHash(value),
            ),
        )
      ) {
        throw invalidResponse("downloader_request", response);
      }
      const existing = data.find((torrent) =>
        [torrent.hash, torrent.infohash_v1, torrent.infohash_v2].some((value) => value?.toLowerCase() === hash),
      );
      if (existing) return { success: true, id: existing.hash, alreadyExists: true };
      return undefined;
    };
    const existing = await findExisting();
    if (existing) return existing;

    // 将通用字段转成qbt字段
    if (options.savePath) {
      // 如果是 qBittorrent 的分类，则设置 autoTMM = true & category = savePath.replace(category_prefix, "")
      if (options.savePath.startsWith(category_prefix)) {
        advanceAddTorrentOptions.autoTMM = true; // 开启自动管理
        formData.append("category", options.savePath.replace(category_prefix, "")); // 分类名称
      } else {
        formData.append("savepath", options.savePath); // Download folder
      }
    }

    if (options.label) {
      formData.append("tags", options.label); // Tags for the torrent
    }

    if (options.addAtPaused) {
      // 同时发送新旧两个参数，让 qBittorrent 自动选择识别
      // qBittorrent < 5.1.0 使用 'paused' 参数
      formData.append("paused", options.addAtPaused ? "true" : "false");
      // qBittorrent 5.1.0+ 使用 'stopped' 参数
      formData.append("stopped", options.addAtPaused ? "true" : "false");
    }

    if (options.uploadSpeedLimit && options.uploadSpeedLimit > 0) {
      // Upload speed limit in bytes/sec, -1 means no limit
      formData.append("upLimit", (options.uploadSpeedLimit * 1024 * 1024).toString());
    }

    // 处理高级选项（Boolean类型）
    for (const key of QBittorrentAdvanceAddTorrentOptionsBooleanKey) {
      if (advanceAddTorrentOptions[key] === true) {
        formData.append(key, "true");
        // qBittorrent 5.3.0（WebAPI 2.16.0）把 skip_checking 改名 seedMode，旧名不再被接受
        // （上游 WebAPI_Changelog 2.16.0 #24724）。与上面 paused/stopped 同办法：两名同发，
        // 各代客户端只认自己那个名字、把不认识的丢掉，不需要版本门。
        if (key === "skip_checking") {
          formData.append("seedMode", "true");
        }
      }
    }

    // qBittorrent < v5.2.0 returns "Ok." or "Fails." as plain text;
    // qBittorrent >= v5.2.0 returns a JSON object with counts and IDs.
    const res = await this.request<"Ok." | "Fails." | QBittorrentAddTorrentResponse>("/torrents/add", {
      method: "post",
      data: formData,
    });

    if (typeof res.data === "object" && res.data !== null) {
      // qBittorrent >= v5.2.0 JSON response
      const jsonData = res.data as QBittorrentAddTorrentResponse;
      const validCounts = [jsonData.success_count, jsonData.failure_count, jsonData.pending_count].every(
        (value) => value === undefined || (Number.isSafeInteger(value) && value >= 0),
      );
      const validIds =
        jsonData.added_torrent_ids === undefined ||
        (Array.isArray(jsonData.added_torrent_ids) && jsonData.added_torrent_ids.every(isInfoHash));
      if (Array.isArray(jsonData) || !validCounts || !validIds) throw invalidResponse("downloader_add", res);
      addResult.success = (jsonData.success_count ?? 0) > 0 && (jsonData.failure_count ?? 0) === 0;
      if (addResult.success && jsonData.added_torrent_ids?.length) {
        addResult.id = jsonData.added_torrent_ids[0];
      }
      if (!addResult.success) {
        addResult.message = {
          success_count: jsonData.success_count ?? 0,
          failure_count: jsonData.failure_count ?? 0,
          pending_count: jsonData.pending_count ?? 0,
          added_torrent_ids: jsonData.added_torrent_ids ?? [],
        } as CAddTorrentResult["message"];
      }
    } else {
      // qBittorrent < v5.2.0 plain text response
      addResult.success = res.data === "Ok.";
      if (!addResult.success) {
        addResult.message = res.data;
      }
    }

    if (!addResult.success) {
      // Another caller may have added the same torrent between our query and POST.
      // If this diagnostic query fails, preserve the original add rejection.
      const duplicate = await findExisting().catch(() => undefined);
      if (duplicate) return duplicate;
      const error = new DownloadError(
        "downloader_add",
        undefined,
        { baseURL: this.config.address, url: "/api/v2/torrents/add", method: "POST" },
        "add_rejected",
      );
      addResult.error = error.detail;
      // Keep the structured counts from newer APIs; do not retain arbitrary response text.
      if (typeof addResult.message !== "object" || addResult.message === null) addResult.message = error.message;
    }
    return addResult;
  }

  async getAllTorrents(): Promise<QbittorrentTorrent[]> {
    const { torrents } = await this.getSyncData();
    return Object.entries(torrents!).map(([hash, torrent]) => {
      let state = CTorrentState.unknown;

      switch (torrent.state) {
        case QbittorrentTorrentState.ForcedDL:
        case QbittorrentTorrentState.Downloading:
        case QbittorrentTorrentState.MetaDL:
        case QbittorrentTorrentState.StalledDL:
          state = CTorrentState.downloading;
          break;
        case QbittorrentTorrentState.Allocating:
          // state = 'stalledDL';
          state = CTorrentState.queued;
          break;
        case QbittorrentTorrentState.ForcedUP:
        case QbittorrentTorrentState.Uploading:
        case QbittorrentTorrentState.StalledUP:
          state = CTorrentState.seeding;
          break;
        case QbittorrentTorrentState.PausedDL:
          state = CTorrentState.paused;
          break;
        case QbittorrentTorrentState.PausedUP:
          // state = 'completed';
          state = CTorrentState.paused;
          break;
        case QbittorrentTorrentState.QueuedDL:
        case QbittorrentTorrentState.QueuedUP:
          state = CTorrentState.queued;
          break;
        case QbittorrentTorrentState.CheckingDL:
        case QbittorrentTorrentState.CheckingUP:
        case QbittorrentTorrentState.QueuedForChecking:
        case QbittorrentTorrentState.CheckingResumeData:
        case QbittorrentTorrentState.Moving:
          state = CTorrentState.checking;
          break;
        case QbittorrentTorrentState.Error:
        case QbittorrentTorrentState.Unknown:
        case QbittorrentTorrentState.MissingFiles:
          state = CTorrentState.error;
          break;
        default:
          break;
      }

      const isCompleted = torrent.progress === 1;

      return {
        id: hash,
        infoHash: hash,
        name: torrent.name,
        state,
        dateAdded: torrent.added_on,
        isCompleted,
        progress: torrent.progress * 100,
        label: torrent.category,
        savePath: torrent.save_path,
        totalSize: torrent.total_size,
        ratio: torrent.ratio,
        uploadSpeed: torrent.upspeed,
        downloadSpeed: torrent.dlspeed,
        totalUploaded: torrent.uploaded,
        totalDownloaded: torrent.downloaded,
        isPrivate: extractIsPrivate(torrent),
        trackerUrls: extractTrackerUrls(torrent),
        raw: torrent,
        clientId: this.config.id,
      } as QbittorrentTorrent;
    });
  }

  // 注意方法虽然支持一次对多个种子进行操作，但仍建议每次均只操作一个种子
  async pauseTorrent(hashes: string | string[] | "all"): Promise<boolean> {
    const data = {
      hashes: hashes === "all" ? "all" : normalizePieces(hashes),
    };
    // qBittorrent 5.0+ (WebAPI 2.11.0+) renamed /torrents/pause to /torrents/stop
    const endpoint = (await this.isApiVersionAtLeast(2, 11)) ? "/torrents/stop" : "/torrents/pause";
    await this.request(endpoint, { method: "post", data });
    return true;
  }

  // 注意方法虽然支持一次对多个种子进行操作，但仍建议每次均只操作一个种子
  async removeTorrent(hashes: string | string[] | "all", removeData: boolean = false): Promise<boolean> {
    const data = {
      hashes: hashes === "all" ? "all" : normalizePieces(hashes),
      deleteFiles: removeData,
    };
    await this.request("/torrents/delete", { method: "post", data });
    return true;
  }

  // 注意方法虽然支持一次对多个种子进行操作，但仍建议每次均只操作一个种子
  async resumeTorrent(hashes: string | string[] | "all"): Promise<any> {
    const data = {
      hashes: hashes === "all" ? "all" : normalizePieces(hashes),
    };
    // qBittorrent 5.0+ (WebAPI 2.11.0+) renamed /torrents/resume to /torrents/start
    const endpoint = (await this.isApiVersionAtLeast(2, 11)) ? "/torrents/start" : "/torrents/resume";
    await this.request(endpoint, { method: "post", data });
    return true;
  }

  private async getClientCategories(): Promise<Record<string, { name: string; savePath: string }>> {
    const { data: categories } =
      await this.request<Record<string, { name: string; savePath: string }>>("/torrents/categories");
    return categories;
  }

  public override async getClientPaths(): Promise<string[]> {
    const savePaths: string[] = await super.getClientPaths();
    const categories = await this.getClientCategories();

    return [...Object.keys(categories).map((cat) => category_prefix + cat), ...savePaths].filter(Boolean);
  }

  // 获取客户端中的已有的标签
  public override async getClientLabels(): Promise<string[]> {
    const { data } = await this.request<string[]>("/torrents/tags");
    return data;
  }

  async getTorrentTrackers(torrent: CTorrent): Promise<string[]> {
    // 首先尝试从 torrent.magnet_uri 中解析出 tracker 列表
    if (typeof torrent === "object" && typeof torrent?.raw?.magnet_uri === "string") {
      const queryString = torrent.raw.magnet_uri.split("?")[1] || "";
      const params = new URLSearchParams(queryString);

      // URLSearchParams 已经会对参数值进行解码，这里直接返回即可，避免二次解码导致 tracker URL 被破坏
      return params.getAll("tr");
    }

    // 不然，则从客户端直接请求获取
    const hash = torrent.infoHash || (torrent.id as string);
    const { data } = await this.request<Array<{ url: string }>>("/torrents/trackers", { params: { hash } });
    return data.map((t) => t.url);
  }

  // 重新校验种子
  override async recheckTorrent(id: any): Promise<boolean> {
    await this.request("/torrents/recheck", {
      method: "post",
      data: { hashes: normalizePieces(id) },
    });
    return true;
  }

  // 调整种子在队列中的位置
  override async moveTorrentInQueue(id: any, direction: TorrentQueueDirection): Promise<boolean> {
    const endpointMap: Record<TorrentQueueDirection, string> = {
      top: "/torrents/topPrio",
      up: "/torrents/increasePrio",
      down: "/torrents/decreasePrio",
      bottom: "/torrents/bottomPrio",
    };
    await this.request(endpointMap[direction], {
      method: "post",
      data: { hashes: normalizePieces(id) },
    });
    return true;
  }

  // 设置单个种子的速度限制（单位 KiB/s，0 表示不限速；qBittorrent 使用 bytes/s，-1 表示不限速）
  override async setTorrentSpeedLimit(id: any, limits: TorrentSpeedLimit): Promise<boolean> {
    const hash = normalizePieces(id);
    const requests: Promise<any>[] = [];

    if (typeof limits.download !== "undefined") {
      requests.push(
        this.request("/torrents/setLimit", {
          method: "post",
          data: { hashes: hash, limit: limits.download > 0 ? limits.download * 1024 : -1 },
        }),
      );
    }

    if (typeof limits.upload !== "undefined") {
      requests.push(
        this.request("/torrents/setUploadLimit", {
          method: "post",
          data: { hashes: hash, limit: limits.upload > 0 ? limits.upload * 1024 : -1 },
        }),
      );
    }

    await Promise.all(requests);
    return true;
  }

  // 设置单个种子的分类（qBittorrent 的 label 即 category）
  override async setTorrentLabel(id: any, label: string): Promise<boolean> {
    await this.request("/torrents/setCategory", {
      method: "post",
      data: { hashes: normalizePieces(id), category: label },
    });
    return true;
  }

  // ─────────────────────────────────────────────
  // 文件级 / peers / tracker 管理（qBittorrent WebAPI v2）
  // ─────────────────────────────────────────────

  private getTorrentHash(torrent: string | CTorrent): string {
    if (typeof torrent === "string") {
      return torrent;
    }
    return (torrent.infoHash || (torrent.id as string)) as string;
  }

  // 文件列表: GET /torrents/files
  override async getTorrentFiles(torrent: string | CTorrent): Promise<CTorrentFile[]> {
    const { data: files } = await this.request<
      Array<{
        index: number;
        name: string;
        size: number;
        progress: number; // 0-1
        priority: number; // 0/1/6/7
        is_seed: boolean;
      }>
    >("/torrents/files", { params: { hash: this.getTorrentHash(torrent) } });

    return files.map((file) => {
      const priority = mapQBittorrentFilePriority(file.priority);
      return {
        index: file.index,
        name: file.name,
        path: file.name,
        size: file.size,
        progress: file.progress * 100,
        priority,
        wanted: priority !== "skip",
        raw: file,
      };
    });
  }

  // 文件优先级/选择: POST /torrents/filePrio，同一优先级合并为一次请求
  override async setTorrentFilePriority(
    torrent: string | CTorrent,
    selections: CTorrentFileSelection[],
  ): Promise<boolean> {
    if (selections.length === 0) {
      return true;
    }
    const hash = this.getTorrentHash(torrent);

    const grouped = new Map<number, string[]>();
    for (const selection of selections) {
      const priority = mapTorrentFilePriorityToQBittorrent(selection.priority);
      const ids = grouped.get(priority) ?? [];
      ids.push(String(selection.index));
      grouped.set(priority, ids);
    }

    for (const [priority, ids] of grouped) {
      await this.request("/torrents/filePrio", {
        method: "post",
        data: { hash, id: ids.join("|"), priority },
      });
    }
    return true;
  }

  // peer 列表: GET /sync/torrentPeers（注意拼写为 torrentPeers 单数词，peers 为按 peer id 键控的对象）
  override async getTorrentPeers(torrent: string | CTorrent): Promise<CTorrentPeer[]> {
    const { data } = await this.request<{
      peers?: Record<
        string,
        {
          client?: string;
          connection?: string;
          country?: string;
          downloaded?: number;
          ip?: string;
          port?: number;
          progress?: number; // 0-1
          uploaded?: number;
          dl_speed?: number;
          up_speed?: number;
          download_speed?: number; // 部分旧版本字段
          upload_speed?: number;
          flags?: string;
          flags_desc?: string;
        }
      >;
    }>("/sync/torrentPeers", { params: { hash: this.getTorrentHash(torrent) } });

    return Object.values(data.peers ?? {}).map((peer) => ({
      ip: peer.ip ?? "",
      port: peer.port,
      client: peer.client,
      progress: (peer.progress ?? 0) * 100,
      downloadSpeed: peer.dl_speed ?? peer.download_speed ?? 0,
      uploadSpeed: peer.up_speed ?? peer.upload_speed ?? 0,
      totalDownloaded: peer.downloaded,
      totalUploaded: peer.uploaded,
      country: peer.country,
      flags: peer.flags_desc ? String(peer.flags_desc).split(",").filter(Boolean) : [],
      raw: peer,
    }));
  }

  // tracker 列表（带状态）: GET /torrents/trackers
  override async getTorrentTrackersDetail(torrent: string | CTorrent): Promise<CTorrentTracker[]> {
    const { data: trackers } = await this.request<
      Array<{
        url: string;
        status: number;
        tier: number;
        msg: string;
        num_seeds?: number;
        num_leeches?: number;
        num_downloaded?: number;
      }>
    >("/torrents/trackers", { params: { hash: this.getTorrentHash(torrent) } });

    return trackers.map((tracker) => ({
      url: tracker.url,
      tier: tracker.tier ?? 0,
      status: mapQbittorrentTrackerState(tracker.status),
      statusMessage: tracker.msg,
      seeds: tracker.num_seeds,
      leeches: tracker.num_leeches,
      downloaded: tracker.num_downloaded,
      enabled: tracker.status !== 0,
      raw: tracker,
    }));
  }

  // 新增 tracker: POST /torrents/addTrackers
  override async addTorrentTracker(torrent: string | CTorrent, url: string): Promise<boolean> {
    await this.request("/torrents/addTrackers", {
      method: "post",
      data: { hash: this.getTorrentHash(torrent), urls: url },
    });
    return true;
  }

  // 删除 tracker: POST /torrents/removeTrackers
  override async removeTorrentTracker(torrent: string | CTorrent, url: string): Promise<boolean> {
    await this.request("/torrents/removeTrackers", {
      method: "post",
      data: { hash: this.getTorrentHash(torrent), urls: url },
    });
    return true;
  }
}

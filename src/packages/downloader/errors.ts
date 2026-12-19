import axios, { isAxiosError, type AxiosRequestConfig } from "axios";

export type DownloadStage =
  "download_link" | "torrent_fetch" | "torrent_parse" | "downloader_auth" | "downloader_request" | "downloader_add";
export type DownloadErrorReason =
  | "http_error"
  | "timeout"
  | "network_error"
  | "request_failed"
  | "auth_rejected"
  | "invalid_torrent"
  | "invalid_response"
  | "add_rejected";

// Signed download routes may put credentials in *any* path segment. Expose only known static route names.
const diagnosticPathSegments = new Set([
  "",
  "api",
  "v1",
  "v2",
  "v3",
  "auth",
  "login",
  "app",
  "version",
  "webapiVersion",
  "torrents",
  "torrent",
  "add",
  "info",
  "files",
  "properties",
  "peers",
  "trackers",
  "download",
  "download.php",
  "rss",
  "dl",
  "dlv2",
  "token",
  "sync",
  "maindata",
]);

export interface DownloadErrorDetail {
  stage: DownloadStage;
  reason: DownloadErrorReason;
  status?: number;
  method?: string;
  endpoint?: string;
}

/** Keep only the request destination: never persist credentials, signed query strings or response bodies. */
export class DownloadError extends Error {
  readonly detail: DownloadErrorDetail;

  constructor(stage: DownloadStage, error?: unknown, config?: AxiosRequestConfig, reason?: DownloadErrorReason) {
    const httpError = isAxiosError(error) ? error : undefined;
    const request = httpError?.config ?? config;
    const status = httpError?.response?.status;
    const detail: DownloadErrorDetail = {
      stage,
      reason:
        reason ??
        (status
          ? "http_error"
          : ["ECONNABORTED", "ETIMEDOUT"].includes(httpError?.code ?? "")
            ? "timeout"
            : httpError?.code === "ERR_NETWORK"
              ? "network_error"
              : "request_failed"),
      ...(status ? { status } : {}),
    };
    if (request) {
      detail.method = (request.method ?? "GET").toUpperCase();
      try {
        const url = new URL(axios.getUri({ baseURL: request.baseURL, url: request.url }));
        if (url.protocol === "http:" || url.protocol === "https:") {
          const pathname = url.pathname
            .split("/")
            .map((segment) => (diagnosticPathSegments.has(segment) ? segment : "[redacted]"))
            .join("/");
          detail.endpoint = `${url.origin}${pathname}`;
        }
      } catch {
        /* A malformed URL must not leak through an error message. */
      }
    }
    super(
      `[${stage}] ${detail.reason}${status ? ` (HTTP ${status})` : ""}${detail.endpoint ? ` — ${detail.method} ${detail.endpoint}` : ""}`,
    );
    this.name = "DownloadError";
    this.detail = detail;
  }
}

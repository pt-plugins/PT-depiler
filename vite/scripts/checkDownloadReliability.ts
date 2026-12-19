/** Run actual downloader/offscreen modules with isolated HTTP, extension and storage boundaries. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import axiosRaw, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "../..");
const handlers = new Map<string, (message: any) => Promise<any>>();
const history = new Map<number, any>();
let metadata: any = { downloaders: {} };
let nextId = 1;
const harness = {
  siteError: undefined as Error | undefined,
  onMessage: (name: string, handler: any) => handlers.set(name, handler),
  sendMessage: async (name: string, key: string) => {
    if (name === "getExtStorage") return key === "metadata" ? structuredClone(metadata) : { download: {} };
    if (name === "updateDNRSessionRules" || name === "removeDNRSessionRuleById") return;
    throw new Error(`Unexpected extension message: ${name}`);
  },
  database: {
    get: async (_store: string, id: number) => structuredClone(history.get(id)),
    put: async (_store: string, record: any) => {
      // Make missing awaits observable: overlapping patches may otherwise overwrite each other.
      await delay(1);
      const id = record.id ?? nextId++;
      history.set(id, structuredClone({ ...record, id }));
      return id;
    },
  },
};
(globalThis as any).__ptdDownloadCheck = harness;
const virtualModules: Record<string, string> = {
  "@/messages.ts": "export const { onMessage, sendMessage } = globalThis.__ptdDownloadCheck;",
  "./site.ts": `export async function getSiteInstance() { return { downloadInterval: 0,
    getTorrentDownloadRequestConfig: async torrent => {
      if (globalThis.__ptdDownloadCheck.siteError) throw globalThis.__ptdDownloadCheck.siteError;
      return {url: torrent.link};
    } }; }`,
  "./logger.ts": "export function logger() {}",
  "../adapter/indexdb.ts": "export const ptdIndexDb = Promise.resolve(globalThis.__ptdDownloadCheck.database);",
};
const server = await createServer({
  root,
  configFile: false,
  server: { middlewareMode: true, watch: null },
  resolve: {
    alias: { "@ptd": resolve(root, "src/packages"), "@": resolve(root, "src/entries"), "~": resolve(root, "src") },
  },
  plugins: [
    {
      name: "download-check-boundaries",
      enforce: "pre",
      resolveId(id, importer) {
        const key = id === resolve(root, "src/entries/messages.ts") ? "@/messages.ts" : id;
        if (key in virtualModules && (key === "@/messages.ts" || importer?.endsWith("/offscreen/utils/download.ts"))) {
          return `\0download-check:${key}`;
        }
      },
      load(id) {
        return id.startsWith("\0download-check:") ? virtualModules[id.slice("\0download-check:".length)] : null;
      },
    },
  ],
});

const cases: Array<[string, () => Promise<void>]> = [];
function check(name: string, fn: () => Promise<void>) {
  cases.push([name, fn]);
}
const config = {
  type: "qBittorrent",
  address: "https://client.invalid/",
  username: "user",
  password: "password",
  timeout: 1000,
};
// Tiny valid torrent, with an independently calculated SHA-1 of its literal bencoded info dictionary.
const info = "d6:lengthi1e4:name4:test12:piece lengthi16384e6:pieces20:xxxxxxxxxxxxxxxxxxxxe";
const torrentBytes = new TextEncoder().encode(`d4:info${info}e`);
const hash = createHash("sha1").update(info).digest("hex");
const sourceURL = "https://tracker.invalid/download.php?id=123&passkey=SECRET#PRIVATE";
const remoteURL = "https://tracker.invalid/download.php";
function response(c: InternalAxiosRequestConfig, data: any = "Ok.", status = 200, headers = {}) {
  return { data, status, statusText: "", headers, config: c };
}
function httpError(c: InternalAxiosRequestConfig, status: number) {
  return new AxiosError(
    `Request failed with status code ${status}`,
    "ERR_BAD_RESPONSE",
    c,
    undefined,
    response(c, "", status),
  );
}

try {
  const { default: QBittorrent } = await server.ssrLoadModule("/src/packages/downloader/entity/qBittorrent.ts");
  const { axios, getRemoteTorrentFile } = await server.ssrLoadModule("/src/packages/downloader/utils.ts");
  const download = await server.ssrLoadModule("/src/entries/offscreen/utils/download.ts");
  const client = (options = {}) => new QBittorrent({ ...config, ...options });
  const add = (qb: any) => qb.addTorrent(remoteURL, { localDownload: false });
  const serveTorrent = () => {
    axiosRaw.defaults.adapter = async (c) =>
      response(c, torrentBytes.buffer, 200, { "content-type": "application/x-bittorrent" });
  };
  let serial = 0;
  function registerDownloader(options = {}) {
    const id = `check-${++serial}`;
    metadata.downloaders[id] = { ...config, id, enabled: true, ...options };
    return id;
  }

  check("expired Cookie sessions reauthenticate once and replay the rejected request", async () => {
    let valid = false,
      logins = 0,
      adds = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) {
        valid = true;
        logins++;
        return response(c);
      }
      adds++;
      if (!valid) throw httpError(c, 403);
      return response(c);
    };
    const qb = client();
    assert.equal((await add(qb)).success, true);
    valid = false;
    assert.equal((await add(qb)).success, true);
    assert.equal(logins, 2);
    assert.equal(adds, 3);
  });
  check("concurrent first requests share one login", async () => {
    let logins = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) {
        logins++;
        await delay(5);
      }
      return response(c);
    };
    const qb = client();
    assert.ok((await Promise.all([add(qb), add(qb), add(qb)])).every((r) => r.success));
    assert.equal(logins, 1);
  });
  check("late 403 responses from an expired session do not invalidate a refreshed session", async () => {
    let valid = false,
      logins = 0,
      rejected = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) {
        logins++;
        valid = true;
        return response(c);
      }
      if (!valid) {
        rejected++;
        await delay(rejected === 1 ? 1 : 15);
        throw httpError(c, 403);
      }
      return response(c);
    };
    const qb = client();
    await add(qb);
    valid = false;
    assert.ok((await Promise.all([add(qb), add(qb), add(qb)])).every((r) => r.success));
    assert.equal(logins, 2);
  });
  check("failed login prevents submission and a later operation can authenticate again", async () => {
    let allowed = false,
      adds = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c, allowed ? "Ok." : "Fails.");
      adds++;
      return response(c);
    };
    const qb = client();
    await assert.rejects(
      () => add(qb),
      (e: any) => e.detail?.stage === "downloader_auth",
    );
    assert.equal(adds, 0);
    allowed = true;
    assert.equal((await add(qb)).success, true);
  });
  check("late expired-session failures share a failed refresh, but a later operation can recover", async () => {
    let logins = 0,
      expired = false,
      rejected = 0,
      recovered = false;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) {
        logins++;
        return response(c, logins === 1 || recovered ? "Ok." : "Fails.");
      }
      if (expired && !recovered) {
        await delay(++rejected === 1 ? 1 : 15);
        throw httpError(c, 403);
      }
      return response(c);
    };
    const qb = client();
    await add(qb);
    expired = true;
    const results = await Promise.allSettled([add(qb), add(qb), add(qb)]);
    assert.ok(results.every((r) => r.status === "rejected" && r.reason.detail?.stage === "downloader_auth"));
    assert.equal(logins, 2);
    recovered = true;
    assert.equal((await add(qb)).success, true);
    assert.equal(logins, 3);
  });
  for (const status of [401, 403]) {
    check(`persistent ${status} is retried only once and preserves request diagnostics`, async () => {
      let logins = 0,
        requests = 0;
      axios.defaults.adapter = async (c) => {
        if (c.url.endsWith("/auth/login")) {
          logins++;
          return response(c);
        }
        requests++;
        throw httpError(c, status);
      };
      await assert.rejects(
        () => add(client()),
        (e: any) => e.detail?.stage === "downloader_request" && e.detail.status === status,
      );
      assert.equal(logins, 2);
      assert.equal(requests, 2);
    });
  }
  for (const failure of [500, "timeout", "network"] as const) {
    check(`${failure} is not replayed`, async () => {
      let requests = 0;
      axios.defaults.adapter = async (c) => {
        if (c.url.endsWith("/auth/login")) return response(c);
        requests++;
        throw typeof failure === "number"
          ? httpError(c, failure)
          : new AxiosError("unsafe SECRET", failure === "timeout" ? "ECONNABORTED" : "ERR_NETWORK", c);
      };
      await assert.rejects(() => add(client()));
      assert.equal(requests, 1);
    });
  }
  check("API Key 403 is not retried with Cookie credentials", async () => {
    let requests = 0;
    axios.defaults.adapter = async (c) => {
      requests++;
      assert.equal(c.headers.get("Authorization"), "Bearer qbt_secret");
      throw httpError(c, 403);
    };
    await assert.rejects(() => add(client({ username: "", password: "qbt_secret" })));
    assert.equal(requests, 1);
  });
  check("204 login and JSON add response remain supported", async () => {
    axios.defaults.adapter = async (c) =>
      c.url.endsWith("/auth/login")
        ? response(c, "", 204)
        : response(c, { success_count: 1, failure_count: 0, added_torrent_ids: [hash] });
    assert.deepEqual(await add(client()), { success: true, id: hash });
  });
  check("JSON add rejections retain diagnostic counts alongside the failure stage", async () => {
    axios.defaults.adapter = async (c) =>
      c.url.endsWith("/auth/login")
        ? response(c)
        : response(c, { success_count: 0, failure_count: 1, pending_count: 0, added_torrent_ids: [] });
    const result = await add(client());
    assert.equal(result.success, false);
    assert.equal(result.error?.stage, "downloader_add");
    assert.deepEqual(result.message, { success_count: 0, failure_count: 1, pending_count: 0, added_torrent_ids: [] });
  });
  check("authentication retry preserves torrent bytes and upload options", async () => {
    serveTorrent();
    let adds = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c);
      if (c.url.endsWith("/torrents/info")) return response(c, []);
      adds++;
      assert.ok(c.data instanceof FormData);
      assert.deepEqual(new Uint8Array(await c.data.get("torrents").arrayBuffer()), torrentBytes);
      assert.equal(c.data.get("savepath"), "/downloads");
      assert.equal(c.data.get("paused"), "true");
      assert.equal(c.data.get("upLimit"), "1048576");
      if (adds === 1) throw httpError(c, 403);
      return response(c);
    };
    assert.equal(
      (
        await client().addTorrent(sourceURL, {
          localDownload: true,
          savePath: "/downloads",
          addAtPaused: true,
          uploadSpeedLimit: 1,
        })
      ).success,
      true,
    );
    assert.equal(adds, 2);
  });
  check("already present local torrent returns its ID without adding or changing options", async () => {
    serveTorrent();
    let adds = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c);
      if (c.url.endsWith("/torrents/info")) {
        assert.equal(c.params.hashes, hash);
        return response(c, [{ hash }]);
      }
      adds++;
      return response(c, "Fails.");
    };
    const result = await client().addTorrent(sourceURL, { localDownload: true, savePath: "/new-path" });
    assert.equal(result.success, true);
    assert.equal(result.alreadyExists, true);
    assert.equal(result.id, hash);
    assert.equal(adds, 0);
  });
  check("magnet hashes match existing tasks case-insensitively", async () => {
    axios.defaults.adapter = async (c) =>
      c.url.endsWith("/auth/login")
        ? response(c)
        : c.url.endsWith("/torrents/info")
          ? response(c, [{ hash }])
          : response(c, "Fails.");
    const result = await client().addTorrent(`magnet:?xt=urn:btih:${hash.toUpperCase()}`);
    assert.equal(result.success, true);
    assert.equal(result.alreadyExists, true);
  });
  check("concurrent addition is recognized after legacy Fails", async () => {
    serveTorrent();
    let lookups = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c);
      if (c.url.endsWith("/torrents/info")) return response(c, ++lookups === 1 ? [] : [{ hash }]);
      return response(c, "Fails.");
    };
    const result = await client().addTorrent(sourceURL, { localDownload: true });
    assert.equal(result.success, true);
    assert.equal(result.alreadyExists, true);
    assert.equal(lookups, 2);
  });
  check("simultaneous same-hash submissions send one POST and mark the follower as existing", async () => {
    serveTorrent();
    let adds = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c);
      if (c.url.endsWith("/torrents/info")) return response(c, []);
      adds++;
      await delay(5);
      return response(c);
    };
    const qb = client();
    const results = await Promise.all([
      qb.addTorrent(sourceURL, { localDownload: true }),
      qb.addTorrent(sourceURL, { localDownload: true }),
    ]);
    assert.equal(adds, 1);
    assert.ok(results.every((r) => r.success));
    assert.equal(results.filter((r) => r.alreadyExists).length, 1);
  });
  check("a failed same-hash submission does not suppress a follower with different options", async () => {
    serveTorrent();
    let adds = 0;
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c);
      if (c.url.endsWith("/torrents/info")) return response(c, []);
      adds++;
      await delay(5);
      return response(c, c.data.get("savepath") === "/invalid" ? "Fails." : "Ok.");
    };
    const qb = client();
    const [bad, good] = await Promise.all([
      qb.addTorrent(sourceURL, { localDownload: true, savePath: "/invalid" }),
      qb.addTorrent(sourceURL, { localDownload: true, savePath: "/valid" }),
    ]);
    assert.equal(bad.success, false);
    assert.equal(good.success, true);
    assert.equal(good.alreadyExists, undefined);
    assert.equal(adds, 2);
  });
  for (const payload of ["<html>SECRET</html>", [{ hash: 123 }], [null]]) {
    check(`malformed torrent lookup (${JSON.stringify(payload)}) has safe structured diagnostics`, async () => {
      serveTorrent();
      axios.defaults.adapter = async (c) => (c.url.endsWith("/auth/login") ? response(c) : response(c, payload));
      await assert.rejects(
        () => client().addTorrent(sourceURL, { localDownload: true }),
        (e: any) => {
          assert.equal(e.detail?.stage, "downloader_request");
          assert.equal(e.detail?.status, 200);
          assert.equal(e.detail?.reason, "invalid_response");
          assert.doesNotMatch(e.message, /SECRET/);
          return true;
        },
      );
    });
  }
  for (const payload of [
    { success_count: 0, failure_count: "SECRET" },
    { success_count: 1, added_torrent_ids: ["SECRET"] },
  ]) {
    check(`malformed add response (${JSON.stringify(payload)}) is not persisted or accepted`, async () => {
      axios.defaults.adapter = async (c) => (c.url.endsWith("/auth/login") ? response(c) : response(c, payload));
      await assert.rejects(
        () => add(client()),
        (e: any) => {
          assert.equal(e.detail?.stage, "downloader_add");
          assert.equal(e.detail?.reason, "invalid_response");
          assert.doesNotMatch(e.message + JSON.stringify(e.detail), /SECRET/);
          return true;
        },
      );
    });
  }
  check("a different torrent is not a duplicate and rejected additions keep diagnostic stage", async () => {
    serveTorrent();
    axios.defaults.adapter = async (c) =>
      c.url.endsWith("/auth/login")
        ? response(c)
        : c.url.endsWith("/torrents/info")
          ? response(c, [{ hash: "0".repeat(40) }])
          : response(c, "Fails.");
    const result = await client().addTorrent(sourceURL, { localDownload: true });
    assert.equal(result.success, false);
    assert.equal(result.error?.stage, "downloader_add");
  });
  check("unidentified remote URLs are never guessed to be duplicates", async () => {
    axios.defaults.adapter = async (c) => (c.url.endsWith("/auth/login") ? response(c) : response(c, "Fails."));
    const result = await add(client());
    assert.equal(result.success, false);
    assert.equal(result.alreadyExists, undefined);
    assert.equal(result.error?.stage, "downloader_add");
  });
  check("site 403 is not treated as downloader auth failure and URLs are redacted", async () => {
    let calls = 0;
    axiosRaw.defaults.adapter = async (c) => {
      throw httpError(c, 403);
    };
    axios.defaults.adapter = async (c) => {
      calls++;
      return response(c);
    };
    await assert.rejects(
      () => client().addTorrent(sourceURL, { localDownload: true }),
      (e: any) => {
        assert.equal(e.detail?.stage, "torrent_fetch");
        assert.equal(e.detail?.status, 403);
        assert.equal(e.detail?.endpoint, "https://tracker.invalid/download.php");
        assert.doesNotMatch(JSON.stringify(e.detail) + e.message, /SECRET|PRIVATE|passkey/);
        return true;
      },
    );
    assert.equal(calls, 0);
  });
  check("invalid content has a distinct torrent parsing error", async () => {
    axiosRaw.defaults.adapter = async (c) =>
      response(c, new TextEncoder().encode("<html>SECRET</html>").buffer, 200, { "content-type": "text/html" });
    await assert.rejects(
      () => getRemoteTorrentFile({ url: sourceURL }),
      (e: any) => e.detail?.stage === "torrent_parse" && !e.message.includes("SECRET"),
    );
  });
  check("malformed binary torrent is reported as parsing failure without leaking its content", async () => {
    axiosRaw.defaults.adapter = async (c) =>
      response(c, new TextEncoder().encode("SECRET").buffer, 200, { "content-type": "application/octet-stream" });
    await assert.rejects(
      () => getRemoteTorrentFile({ url: sourceURL }),
      (e: any) => e.detail?.stage === "torrent_parse" && !e.message.includes("SECRET"),
    );
  });
  check("diagnostics remove URL userinfo and query parameters on relative requests", async () => {
    axiosRaw.defaults.adapter = async (c) => {
      throw httpError(c, 403);
    };
    await assert.rejects(
      () =>
        getRemoteTorrentFile({
          baseURL: "https://user:SECRET@tracker.invalid/base/",
          url: "download?token=SECRET#PRIVATE",
        }),
      (e: any) => {
        assert.equal(e.detail.endpoint, "https://tracker.invalid/[redacted]/download");
        assert.doesNotMatch(e.message + JSON.stringify(e.detail), /SECRET|PRIVATE|user:|token=/);
        return true;
      },
    );
  });
  check("diagnostics redact tokens and filenames embedded in URL paths", async () => {
    axiosRaw.defaults.adapter = async (c) => {
      throw httpError(c, 403);
    };
    await assert.rejects(
      () => getRemoteTorrentFile({ url: "https://tracker.invalid/download/SECRET/file.torrent?passkey=SECRET" }),
      (e: any) => {
        assert.equal(e.detail.endpoint, "https://tracker.invalid/download/[redacted]/[redacted]");
        assert.doesNotMatch(e.message + JSON.stringify(e.detail), /SECRET|file.torrent/);
        return true;
      },
    );
  });
  check("configuration cache refreshes feature flags and shares concurrent initialization", async () => {
    const id = registerDownloader({ feature: { BypassCSRF: false } });
    const [a, b] = await Promise.all([download.getDownloaderInstance(id), download.getDownloaderInstance(id)]);
    assert.equal(a, b);
    metadata.downloaders[id].feature.BypassCSRF = true;
    const c = await download.getDownloaderInstance(id);
    assert.notEqual(a, c);
    assert.equal(c.config.feature.BypassCSRF, true);
    assert.equal(c, await download.getDownloaderInstance(id));
    delete metadata.downloaders[id];
    assert.equal(await download.getDownloaderInstance(id), null);
    metadata.downloaders[id] = { ...config, id, enabled: true, feature: { BypassCSRF: true } };
    assert.notEqual(await download.getDownloaderInstance(id), c);
  });
  check("history persists duplicate results and clears old failures when a retry succeeds", async () => {
    serveTorrent();
    axios.defaults.adapter = async (c) =>
      c.url.endsWith("/auth/login")
        ? response(c)
        : c.url.endsWith("/torrents/info")
          ? response(c, [{ hash }])
          : response(c, "Fails.");
    const id = registerDownloader();
    history.set(123, {
      id: 123,
      downloadStatus: "failed",
      errorMessage: "old failure",
      errorDetail: { stage: "downloader_request" },
    });
    const result = await handlers.get("downloadTorrent")!({
      data: {
        downloadId: 123,
        downloaderId: id,
        torrent: { link: sourceURL },
        addTorrentOptions: { localDownload: true },
      },
    });
    assert.equal(result.downloadStatus, "completed");
    assert.equal(history.get(123).addTorrentResult?.alreadyExists, true);
    assert.equal(history.get(123).errorMessage, undefined);
    assert.equal(history.get(123).errorDetail, undefined);
  });
  check("a failed instance initialization is evicted and the same configuration can recover", async () => {
    const { requireContext } = await server.ssrLoadModule("/src/packages/downloader/index.ts");
    let loads = 0;
    requireContext["./entity/check-loader.ts"] = async () => {
      if (++loads === 1) throw new Error("temporary module load failure");
      return { default: QBittorrent };
    };
    const id = registerDownloader({ type: "check-loader" });
    await assert.rejects(() => download.getDownloaderInstance(id));
    const restored = await download.getDownloaderInstance(id);
    assert.equal(restored.config.id, id);
    assert.equal(restored, await download.getDownloaderInstance(id));
    assert.equal(loads, 2);
    delete requireContext["./entity/check-loader.ts"];
  });
  check("history keeps the actual failing request stage and status", async () => {
    serveTorrent();
    axios.defaults.adapter = async (c) => {
      if (c.url.endsWith("/auth/login")) return response(c);
      throw httpError(c, 403);
    };
    const id = registerDownloader();
    const result = await handlers.get("downloadTorrent")!({
      data: { downloaderId: id, torrent: { link: sourceURL }, addTorrentOptions: { localDownload: true } },
    });
    const stored = history.get(result.downloadId);
    assert.equal(result.downloadStatus, "failed");
    assert.equal(stored.errorDetail?.stage, "downloader_request");
    assert.equal(stored.errorDetail?.status, 403);
    assert.match(stored.errorDetail.endpoint, /^https:\/\/client.invalid\//);
  });
  check("failed site download-link generation is persisted instead of leaving history pending", async () => {
    harness.siteError = httpError(
      { url: "https://tracker.invalid/api/token?sign=SECRET", method: "post" } as InternalAxiosRequestConfig,
      403,
    );
    try {
      const result = await handlers.get("downloadTorrent")!({
        data: {
          downloaderId: registerDownloader(),
          torrent: { site: "test-site", link: sourceURL },
          addTorrentOptions: { localDownload: true },
        },
      });
      assert.equal(result.downloadStatus, "failed");
      const stored = history.get(result.downloadId);
      assert.equal(stored.errorDetail?.stage, "download_link");
      assert.equal(stored.errorDetail?.endpoint, "https://tracker.invalid/api/token");
      assert.equal(stored.errorDetail?.status, 403);
    } finally {
      harness.siteError = undefined;
    }
  });

  let failed = 0;
  for (const [name, run] of cases) {
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed++;
      console.error(`FAIL ${name}\n`, error);
    }
  }
  console.log(`Download reliability: ${cases.length - failed}/${cases.length} passed`);
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
  delete (globalThis as any).__ptdDownloadCheck;
}

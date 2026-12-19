import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build, type Plugin, type ResolvedConfig } from "vite";

import { pickSiteMetadataIndexEntry } from "../../src/packages/site/utils/metadataIndex.ts";
import type { TSiteMetadataIndex } from "../../src/packages/site/types/metadataIndex.ts";
import type { TSocialPageUrlPatternsIndex } from "../../src/packages/social/types.ts";
import { installBrowserStubs } from "../utils/browserStubs.ts";

/**
 * 构建期生成两类轻量虚拟模块，供运行时只读固定数据、不拉起完整依赖图：
 *
 * - `virtual:site-metadata-index`：站点定义轻量索引（`siteMetadataIndex`）。
 *   站点定义被 `import.meta.glob` 拆成一个个独立 chunk，全仓有十几处（Topbar 的 isDead、
 *   MyData 的 type/aka、SetSearchSolution 的 isDead/name/urls、AddDialog / 一键导入的整张列表……）
 *   只为了读固定属性就把完整定义拉起来解析。实测（Node + 真实产物 + DOM 打桩）：
 *
 *   | 项 | 数字 |
 *   |---|---|
 *   | 363 个定义 chunk 顺序加载 | 828 / 839 / 884 ms |
 *   | 并发度 8 | 934 ms（**没有收益**——瓶颈是解析 CPU，不是 I/O） |
 *   | 模块缓存热了之后 | 5.8 ms |
 *   | 本索引（363 个站点） | 约 106 KB |
 *
 * - `virtual:social-page-url-patterns`：社交站点页面匹配规则轻量索引
 *   （`socialPageUrlPatternsIndex`）。每个 social entity 自己维护 `pageParserMatches`
 *   （URL 规则 + DOM 解析器），这是唯一数据源；这里从真实的 `socialPageParserMatchesMap`
 *   抽每条 URL 规则的正则源串（原本就是字符串的保持原样），避免在源码里另写第二份正则表。
 *   Service Worker 的 `matchContentScriptPage` 只需几 KB 规则数据即可在本地判定页面归属，
 *   不会把 axios、Sizzle、各实体 DOM 解析器等重型依赖打进 SW，也无需再唤醒 offscreen。
 *
 * ## 为什么值不会漂移
 *
 * 生成时用 Vite 的 SSR 构建把**真正的** `src/packages/site/index.ts` /
 * `src/packages/social/index.ts` 打成包（`import.meta.glob` 由 Vite 展开），在 Node 里
 * 配合一份最小 DOM 打桩求值：
 * - 站点索引对每个 id 调 `getDefinedSiteMetadata()`（含 `restoreSecureLink` 还原 rot13、
 *   `tags ??= []`、`timezoneOffset` 补全），再交给 `pickSiteMetadataIndexEntry()` 抽取字段；
 * - 社交规则索引读 `socialPageParserMatchesMap`，只取规则源串。
 * 所以「索引里有什么」只有一处定义，新增/调整定义或 entity 后会自动同步。
 *
 * ## 成本
 *
 * - 只在真的有人 import 对应的虚拟模块时才生成（`load()` 里惰性触发，没用到就不花钱）；
 * - 进程内 memo，一次 `vite build` 的多个子构建只生成一次；
 * - 结果按源码 + 抽取逻辑的 sha256 缓存到 `node_modules/.cache/`，命中就直接复用
 *   （站点索引一次生成实测约 5 s，缓存命中可跳过 Vite 打包 1.6 s + 求值 3.2 s）。
 */
const SITE_INDEX_VIRTUAL_ID = "virtual:site-metadata-index";
const SOCIAL_PATTERNS_VIRTUAL_ID = "virtual:social-page-url-patterns";
const RESOLVED_SITE_INDEX_ID = "\0" + SITE_INDEX_VIRTUAL_ID;
const RESOLVED_SOCIAL_PATTERNS_ID = "\0" + SOCIAL_PATTERNS_VIRTUAL_ID;

/** 索引格式版本：改了字段集或抽取口径就 +1，用来让磁盘缓存失效 */
const SITE_INDEX_FORMAT_VERSION = 1;
const SOCIAL_PATTERNS_FORMAT_VERSION = 1;

const SITE_PACKAGE_DIR = path.join("src", "packages", "site");
const SOCIAL_PACKAGE_DIR = path.join("src", "packages", "social");
const SITE_INDEX_CACHE_FILE = path.join("node_modules", ".cache", "pt-depiler", "site-metadata-index.json");
const SOCIAL_PATTERNS_CACHE_FILE = path.join("node_modules", ".cache", "pt-depiler", "social-page-url-patterns.json");
const SITE_INDEX_BUILD_WORK_DIR = path.join("node_modules", ".cache", "pt-depiler", "site-metadata-index-build");
const SOCIAL_PATTERNS_BUILD_WORK_DIR = path.join(
  "node_modules",
  ".cache",
  "pt-depiler",
  "social-page-url-patterns-build",
);

/** 站点索引只依赖这些源码，任何一个变了都必须重新生成 */
function collectSiteSourceFiles(root: string): string[] {
  const files: string[] = [];
  for (const subDir of ["definitions", "schemas"]) {
    const dir = path.join(root, SITE_PACKAGE_DIR, subDir);
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith(".ts")) files.push(path.join(dir, name));
    }
  }
  // 抽取逻辑本身也参与 hash，否则「改了字段集但缓存没失效」。
  // 类型文件也一起算进来：给 ISiteMetadataIndexEntry 加字段却忘了动抽取函数时，
  // 缓存的旧索引会缺字段，而消费方只会静默拿到 undefined
  files.push(path.join(root, SITE_PACKAGE_DIR, "utils", "metadataIndex.ts"));
  files.push(path.join(root, SITE_PACKAGE_DIR, "utils", "helper.ts"));
  files.push(path.join(root, SITE_PACKAGE_DIR, "types", "metadataIndex.ts"));
  return files.sort();
}

/** 社交规则索引随整个 social 包源码变化 */
function collectSocialSourceFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts")) files.push(full);
    }
  };
  walk(path.join(root, SOCIAL_PACKAGE_DIR));
  return files.sort();
}

function computeSourceHash(config: ResolvedConfig, formatVersion: number, files: string[], extra?: string): string {
  const hash = crypto.createHash("sha256");
  hash.update(`v${formatVersion}`);
  if (extra) hash.update(extra);
  for (const file of files) {
    hash.update(path.relative(config.root, file).replace(/\\/g, "/"));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest("hex").slice(0, 32);
}

function computeSiteSourceHash(config: ResolvedConfig): string {
  // 站点定义 / schema 允许通过 VITE_* 编译期宏控制元数据（如 VITE_ENABLE_AVISTAZ_USER_INFO_FETCHING），
  // 必须纳入缓存 key，否则切换宏编译时会命中旧磁盘索引。
  const viteEnvEntries = Object.entries(config.env)
    .filter(([key]) => key.startsWith("VITE_"))
    .sort(([a], [b]) => a.localeCompare(b));
  return computeSourceHash(
    config,
    SITE_INDEX_FORMAT_VERSION,
    collectSiteSourceFiles(config.root),
    JSON.stringify(viteEnvEntries),
  );
}

function computeSocialSourceHash(config: ResolvedConfig): string {
  return computeSourceHash(config, SOCIAL_PATTERNS_FORMAT_VERSION, collectSocialSourceFiles(config.root));
}

/**
 * 把一段入口源码用 Vite 的 SSR 模式打成一个包，写到临时目录后在 Node 里配合 DOM 打桩求值，
 * 返回指定导出函数的结果。`configFile: false` 避免把本插件再加载一遍（否则递归）。
 */
async function evaluateSsrEntry<T>(
  config: ResolvedConfig,
  workDirRelative: string,
  entrySource: string,
  exportName: string,
): Promise<T> {
  const root = config.root;
  const workDir = path.join(root, workDirRelative);
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  const entryFile = path.join(workDir, "entry.ts");
  fs.writeFileSync(entryFile, entrySource, "utf8");

  // 复用主构建的 alias / define，避免两处各写一份而漂移。
  const buildOutput = await build({
    configFile: false,
    root,
    mode: config.mode,
    envDir: config.envDir,
    logLevel: "error",
    publicDir: false,
    define: config.define,
    resolve: { alias: config.resolve.alias },
    build: {
      ssr: true,
      write: false,
      minify: false,
      target: "esnext",
      emptyOutDir: false,
      rollupOptions: {
        input: entryFile,
        output: { format: "es", entryFileNames: "entry.mjs", chunkFileNames: "chunks/[name]-[hash].mjs" },
      },
    },
  });

  // write: false ⇒ 不会是 RollupWatcher；Vite 的返回类型是三者的联合，这里收窄一下
  const bundle = (Array.isArray(buildOutput) ? buildOutput[0] : buildOutput) as Extract<
    Awaited<ReturnType<typeof build>>,
    { output: unknown }
  >;
  for (const output of bundle.output) {
    const dest = path.join(workDir, output.fileName);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, output.type === "chunk" ? output.code : output.source);
  }

  const restoreStubs = installBrowserStubs();
  try {
    const entryModule = (await import(pathToFileURL(path.join(workDir, "entry.mjs")).href)) as Record<
      string,
      (() => T | Promise<T>) | undefined
    >;
    const buildEntry = entryModule[exportName];
    if (typeof buildEntry !== "function") {
      throw new Error(`SSR 入口缺少导出函数 ${exportName}`);
    }
    return await buildEntry();
  } finally {
    restoreStubs();
  }
}

/**
 * 用 Vite 的 SSR 构建把整个 `@ptd/site`（含全部站点定义）打成一个包，写到临时目录后
 * 在 Node 里求值，逐个抽出轻量索引。
 */
async function generateSiteMetadataIndex(config: ResolvedConfig): Promise<TSiteMetadataIndex> {
  const siteIndexPath = path.join(config.root, SITE_PACKAGE_DIR, "index.ts").replace(/\\/g, "/");
  const allSiteMetadata = await evaluateSsrEntry<Record<string, Parameters<typeof pickSiteMetadataIndexEntry>[0]>>(
    config,
    SITE_INDEX_BUILD_WORK_DIR,
    `import { definitionList, getDefinedSiteMetadata } from ${JSON.stringify(siteIndexPath)};

export async function buildAllSiteMetadata() {
  const allSiteMetadata = {};
  for (const siteId of definitionList) {
    allSiteMetadata[siteId] = await getDefinedSiteMetadata(siteId);
  }
  return allSiteMetadata;
}
`,
    "buildAllSiteMetadata",
  );
  return Object.fromEntries(
    Object.entries(allSiteMetadata).map(([siteId, metadata]) => [siteId, pickSiteMetadataIndexEntry(metadata)]),
  );
}

/**
 * 用 Vite 的 SSR 构建把整个 `@ptd/social` 打成一个包，在 Node 里配合 DOM 打桩求值，
 * 只抽出各 entity 的页面匹配规则源串。
 */
async function generateSocialPageUrlPatterns(config: ResolvedConfig): Promise<TSocialPageUrlPatternsIndex> {
  const socialIndexPath = path.join(config.root, SOCIAL_PACKAGE_DIR, "index.ts").replace(/\\/g, "/");
  return await evaluateSsrEntry<TSocialPageUrlPatternsIndex>(
    config,
    SOCIAL_PATTERNS_BUILD_WORK_DIR,
    `import { socialPageParserMatchesMap } from ${JSON.stringify(socialIndexPath)};

export function buildSocialPageUrlPatterns() {
  const result: Record<string, string[]> = {};
  for (const [socialSite, matches] of Object.entries(socialPageParserMatchesMap)) {
    result[socialSite] = matches.map(([pattern]) => (typeof pattern === "string" ? pattern : pattern.source));
  }
  return result;
}
`,
    "buildSocialPageUrlPatterns",
  );
}

function readCachedIndex<T>(cacheFile: string, sourceHash: string): T | undefined {
  if (!fs.existsSync(cacheFile)) return undefined;
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    return cached?.sourceHash === sourceHash ? (cached.index as T) : undefined;
  } catch {
    return undefined; // 缓存坏了就按未命中处理，重新生成即可
  }
}

interface IIndexLoader<T> {
  load(): Promise<T>;
  invalidate(): void;
}

function createIndexLoader<T>(
  config: ResolvedConfig,
  options: {
    label: string;
    cacheFile: string;
    computeSourceHash: () => string;
    generate: () => Promise<T>;
  },
): IIndexLoader<T> {
  let promise: Promise<T> | undefined;

  return {
    load() {
      promise ??= (async () => {
        const sourceHash = options.computeSourceHash();
        const cacheFile = path.join(config.root, options.cacheFile);

        const cached = readCachedIndex<T>(cacheFile, sourceHash);
        if (cached !== undefined) return cached;

        const index = await options.generate();
        try {
          fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
          fs.writeFileSync(cacheFile, JSON.stringify({ sourceHash, index }));
        } catch (error) {
          config.logger.warn(`[${options.label}] 索引缓存写入失败（不影响本次使用）：${String(error)}`);
        }
        return index;
      })();

      return promise;
    },
    invalidate() {
      promise = undefined;
    },
  };
}

export function vitePluginGenerateVirtualModule(): Plugin {
  let config: ResolvedConfig;
  let siteIndexLoader: IIndexLoader<TSiteMetadataIndex>;
  let socialPatternsLoader: IIndexLoader<TSocialPageUrlPatternsIndex>;

  return {
    name: "vite-plugin-generate-virtual-module",

    configResolved(resolvedConfig) {
      config = resolvedConfig;
      siteIndexLoader = createIndexLoader<TSiteMetadataIndex>(config, {
        label: "site-metadata-index",
        cacheFile: SITE_INDEX_CACHE_FILE,
        computeSourceHash: () => computeSiteSourceHash(config),
        generate: () => generateSiteMetadataIndex(config),
      });
      socialPatternsLoader = createIndexLoader<TSocialPageUrlPatternsIndex>(config, {
        label: "social-page-url-patterns",
        cacheFile: SOCIAL_PATTERNS_CACHE_FILE,
        computeSourceHash: () => computeSocialSourceHash(config),
        generate: () => generateSocialPageUrlPatterns(config),
      });
    },

    resolveId(id) {
      if (id === SITE_INDEX_VIRTUAL_ID) return RESOLVED_SITE_INDEX_ID;
      if (id === SOCIAL_PATTERNS_VIRTUAL_ID) return RESOLVED_SOCIAL_PATTERNS_ID;
      return undefined;
    },

    async load(id) {
      if (id === RESOLVED_SITE_INDEX_ID) {
        let index: TSiteMetadataIndex;
        try {
          index = await siteIndexLoader.load();
        } catch (error) {
          // 生成失败要让构建红掉，而不是悄悄给一个空索引
          throw new Error(`[site-metadata-index] 站点轻量索引生成失败：${String(error)}`, { cause: error });
        }
        return `export const siteMetadataIndex = ${JSON.stringify(index)};`;
      }

      if (id === RESOLVED_SOCIAL_PATTERNS_ID) {
        let index: TSocialPageUrlPatternsIndex;
        try {
          index = await socialPatternsLoader.load();
        } catch (error) {
          throw new Error(`[social-page-url-patterns] 社交页面匹配规则索引生成失败：${String(error)}`, {
            cause: error,
          });
        }
        return `export const socialPageUrlPatternsIndex = ${JSON.stringify(index)};`;
      }

      return undefined;
    },

    // dev 下改了站点定义 / schema / social entity 要让对应索引重新生成，否则一直用旧的
    configureServer(server) {
      const siteWatchDirs = ["definitions", "schemas"].map((subDir) =>
        path.join(config.root, SITE_PACKAGE_DIR, subDir),
      );
      const socialWatchDir = path.join(config.root, SOCIAL_PACKAGE_DIR);
      server.watcher.add([...siteWatchDirs, socialWatchDir]);

      const invalidate = (resolvedId: string, loader: { invalidate(): void }) => {
        loader.invalidate();
        const module = server.moduleGraph.getModuleById(resolvedId);
        if (module) server.moduleGraph.invalidateModule(module);
      };

      const onSourceFileChanged = (file: string) => {
        if (siteWatchDirs.some((dir) => file.startsWith(dir))) {
          invalidate(RESOLVED_SITE_INDEX_ID, siteIndexLoader);
        }
        if (file.startsWith(socialWatchDir) && file.endsWith(".ts")) {
          invalidate(RESOLVED_SOCIAL_PATTERNS_ID, socialPatternsLoader);
        }
      };

      server.watcher.on("add", onSourceFileChanged);
      server.watcher.on("change", onSourceFileChanged);
      server.watcher.on("unlink", onSourceFileChanged);
    },
  };
}

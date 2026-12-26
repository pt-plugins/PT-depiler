export type TSiteHostMap = Record<string, string>;

export function normalizeSiteHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/**
 * Return the normalized host for an http(s) URL; non-http(s) links and invalid URLs return undefined.
 */
export function getHttpUrlHost(value: string | undefined, base?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return normalizeSiteHost(url.host);
  } catch {
    return undefined;
  }
}

export function findSiteIdByHost(siteHostMap: TSiteHostMap | undefined, host: string): string | undefined {
  const normalized = normalizeSiteHost(host);
  for (const [siteHost, siteId] of Object.entries(siteHostMap ?? {})) {
    if (normalizeSiteHost(siteHost) === normalized) return siteId;
  }
  return undefined;
}

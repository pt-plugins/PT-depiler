import type { ISocialInformation, TSupportSocialSite$1 } from "@ptd/social";
import { getSocialSiteInformation, socialPageParserMatchesMap } from "@ptd/social";

import { onMessage, sendMessage } from "@/messages.ts";
import type { IConfigPiniaStorageSchema } from "@/shared/types.ts";

import { ptdIndexDb } from "../adapter/indexdb.ts";
import { logger } from "../utils/logger.ts";

interface IGetSocialInformationOptions {
  force?: boolean;
  requireSummary?: boolean;
  requireMetadata?: boolean;
}

// 记录本次会话中已经因缺失字段联网重取过的 key，避免对源本身就不提供
// 简介/元数据的条目在每次调用时反复联网（绕过 cacheDay TTL）。
const enrichmentAttemptedKeys = new Set<string>();

export async function getSocialInformation(
  site: TSupportSocialSite$1,
  sid: string,
  options: IGetSocialInformationOptions = {},
): Promise<ISocialInformation> {
  const configStoreRaw = (await sendMessage("getExtStorage", "config")) as IConfigPiniaStorageSchema;
  const socialInformationConfig = configStoreRaw.socialSiteInformation ?? {};

  const key = `${site}:${sid}`;
  let stored = await (await ptdIndexDb).get("social_information", key);

  const isExpired = stored && stored.createAt < Date.now() - 86400000 * (socialInformationConfig.cacheDay ?? 3);
  // 仅在本会话尚未因缺失字段重取过该 key 时才允许补取，避免源本身无数据时反复联网。
  const canRetryForMissingFields = !enrichmentAttemptedKeys.has(key);
  const isMissingRequiredSummary = canRetryForMissingFields && options.requireSummary && stored && !stored.summary;
  const isMissingRequiredMetadata =
    canRetryForMissingFields &&
    options.requireMetadata &&
    stored &&
    (!stored.releaseYear || !stored.region || !stored.genres?.length);

  const shouldMarkEnrichmentAttempted = isMissingRequiredSummary || isMissingRequiredMetadata;

  if (options.force || !stored || isExpired || shouldMarkEnrichmentAttempted) {
    stored = await getSocialSiteInformation(site, sid, socialInformationConfig);
    if (shouldMarkEnrichmentAttempted) {
      enrichmentAttemptedKeys.add(key);
    }
    if (stored && (stored.title !== "" || stored.poster !== "")) {
      await setSocialInformation(site, sid, stored);
    }
    logger({ msg: `getSocialInformation for ${site} with sid: ${sid}`, data: stored });
  }

  return stored as ISocialInformation;
}

onMessage("getSocialInformation", async ({ data: { site, sid } }) => await getSocialInformation(site, sid));

// 内部消息（SW 的 matchContentScriptPage → 本上下文）：social 包的正则聚合在这里已有完整依赖，
// 由这里判断后回传命中的社交站点名，避免把 social 包带进 SW 或 content-script 引导（见 issue #1467）
onMessage("matchSocialPage", async ({ data: url }) => {
  for (const [socialSite, patternMatches] of Object.entries(socialPageParserMatchesMap)) {
    for (const [pattern] of patternMatches) {
      if (new RegExp(pattern, "i").test(url)) {
        return socialSite as TSupportSocialSite$1;
      }
    }
  }
  return null;
});

export async function setSocialInformation(site: TSupportSocialSite$1, sid: string, val: ISocialInformation) {
  const key = `${site}:${sid}`;
  return await (await ptdIndexDb).put("social_information", val, key);
}

export async function deleteSocialInformation(site: TSupportSocialSite$1, sid: string) {
  const key = `${site}:${sid}`;
  return await (await ptdIndexDb).delete("social_information", key);
}

export async function clearSocialInformation() {
  return await (await ptdIndexDb).clear("social_information");
}

onMessage("clearSocialInformationCache", async () => {
  await clearSocialInformation();
});

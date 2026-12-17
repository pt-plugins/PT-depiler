import { socialPageUrlPatternsIndex } from "virtual:social-page-url-patterns";

import type { TSupportSocialSite } from "./types.ts";

export { socialPageUrlPatternsIndex };

/**
 * 判断 URL 命中的社交站点。
 *
 * 规则来自构建期虚拟模块（见 vite/plugin/generateVirtualModule.ts），由各 entity 的
 * `pageParserMatches` 提取而来，不在源码中另维护一份正则表；消费方也不会因此引入整个 social 包。
 */
export function matchSocialPageUrl(url: string): TSupportSocialSite | null {
  for (const [socialSite, patterns] of Object.entries(socialPageUrlPatternsIndex) as Array<
    [TSupportSocialSite, string[]]
  >) {
    for (const pattern of patterns) {
      if (new RegExp(pattern, "i").test(url)) {
        return socialSite;
      }
    }
  }
  return null;
}

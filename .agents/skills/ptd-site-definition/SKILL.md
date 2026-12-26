---
name: ptd-site-definition
description: 为 PT-depiler 仓库新增或修改 PT/BT 站点定义文件（src/packages/site/definitions/*.ts）时使用。覆盖：判定站点所属引擎、编写 siteMetadata（id/urls/version/category/search/userInfo/levelRequirements）、编写选择器与 filters、覆写引擎类方法、以及提交前的类型检查与静态校验。Use when adding support for a new tracker site, editing an existing site definition, adapting a NexusPHP / Unit3D / Gazelle / GazelleJSONAPI / AvistazNetwork / Luminance / Rartracker / TCG / Torznab (generic API protocol) site, or when the task mentions definitions/、schemas/、siteMetadata、search selectors、userInfo process、torznab。
---

# PT-depiler 站点定义（site definition）编写

目标产物是 `src/packages/site/definitions/<id>.ts`：一个文件定义一个站点，导出 `siteMetadata: ISiteMetadata`，按需再导出一个覆写引擎行为的 `default class`。本 skill 只讲「如何写这个文件」；修改 `types/` 公共类型或 `schemas/` 引擎实现属于另一层次的工作，除非用户明确要求，不要顺手改动。

## 先理解加载机制（决定了哪些东西必须写、哪些不用写）

- `src/packages/site/index.ts:21-29` 用 `import.meta.glob` 自动收集 `schemas/*.ts` 与 `definitions/*.ts`。**新增定义文件不需要注册到任何列表**，文件名（去扩展名）就是 siteId。
- 实例构造顺序见 `index.ts:79-102`：
  1. definition 导出了 `default class` → 直接用它；
  2. 否则取 `siteMetadata.schema` 指向的 schema 类；
  3. `schema` 值在 `schemas/` 里没有对应实现 → 按 `type` 回落 `AbstractPrivateSite`（private）或 `AbstractBittorrentSite`（public）。
- `index.ts:41-42`：`siteMetadata.schema` 缺省时同样按 `type` 回落，所以**不写 `schema` 也合法**。
- **`SchemaMetadata` 不会被自动合并**：`index.ts:100-101` 从 schema 模块只取 `default class`。definition 必须自己写 `...SchemaMetadata` 才能拿到引擎默认值（如 `search`/`userInfo`/`detail`），否则该站点的这些配置就是空的。
- `index.ts:53-59`：`urls` / `legacyUrls` / `trackerUrls` 会做 rot13 还原后再使用（**只有这三个字段会还原**，其它字段里写 `uggcf://` 不会被解出来）。
- `index.ts:59-60`：`tags` 缺省为 `[]`；`timezoneOffset` 缺省为 `NexusPHP` 站点 `+0800`、其余 `+0000`。

## 工作流

1. **判定引擎**：先确定目标站点由哪个 schema 承载（NexusPHP / Unit3D / Gazelle / GazelleJSONAPI / AvistazNetwork / Luminance / Rartracker / TCG / Torznab（通用 API 协议，非站点架构）/ 仅基类）。判定依据写在各个引擎文档的「判定站点是否属于该引擎」一节。
2. **读该引擎的 reference**：见下方「按需读取」。**不要凭记忆套模板**，不同 schema 的 `SchemaMetadata` 默认值差异很大。
3. **收集事实**：category 的 value→name、搜索入口、选择器、等级要求必须来自真实页面、接口响应或站点规则页。拿不到就明确写出假设并向用户确认，**严禁为了让文件"看起来完整"而编造数值、选择器或接口路径**。
4. **写文件**：以同引擎既有定义文件为骨架（`...SchemaMetadata` 展开 + 覆写差异项），只写与默认值不同的部分。
5. **校验**：跑 `pnpm check`（`vue-tsc --noEmit` + 站点定义的静态校验，见下），必要时跑 `pnpm format`。
6. **交付**：说明改了什么、依据是什么、哪些值来自真实站点、哪些是待确认的假设。

## 硬性规则

- **id = 文件名**，必须匹配 `/[0-9a-z]+/`（无大写、无特殊字符，见 `types/site.ts:36-44`）。若 Jackett 有同名站点配置，优先与其命名一致。
- **version**：必填数字，既有定义全部显式声明（2026-10 的 master 上 410 个定义文件无一例外）。`types/site.ts:46-54` 的约定是「模板类 `-1`；`NexusPHP` / `Unit3D` / `Gazelle` / `GazelleJSONAPI` / `AvistaZ` 系 `0` 且无需递增；其余站点 >0」。
  但仓库现状与文字约定不一致：引擎类定义普遍写 `1`（2026-10 统计：NexusPHP 169 个定义、Unit3D 61 个定义里 57 个写 `1` / 4 个写 `2`），模板类站点也常写 `1`。
  实际做法：**跟随同引擎既有文件的取值**（绝大多数是 `1`），同一站点内保持一致；修改既有站点时不要顺手改这个字段（除非该站点本来就用 `YYYYMMDD` 式自定义版本号）。
- **urls**：第一个是默认使用地址；支持 https 就优先 https；敏感站点网址可写成 rot13（`uggc://` / `uggcf://`，类型见 `types/base.ts:11-21`，还原见 `utils/html.ts:49`）。
- **成人站点（`tags` 含 `成人` / `XXX` / `Adult`，大小写不敏感）的 `urls` / `legacyUrls` / `trackerUrls` 必须全部写成 rot13**，由 `vite/scripts/checkSiteDefinition.ts` 强制（error）。配套约束：
  - 这三个字段是**唯一**会被 `restoreSecureLink` 还原的地方，所以 `favicon`（不还原）、`Origin`/`Referer` 请求头、绝对的 `search.requestConfig.url` 等字段里也不得再出现本站域名的明文 —— 改成从 `restoreSecureLink("uggcf://...")` 派生的模块级常量、本地图标（`./x.png`），或者省略该字段（favicon 省略后会由 `utils/favicon.ts` 从首页自动解析）。校验器会按「明文地址的 host 是否命中本站已收录域名」来报错。
  - 站点登录态/请求头需要明文域名时，范例见 `definitions/pussytorrents.ts` 的 `SITE_ORIGIN`。
- **legacyUrls**：更换域名时**不要**删 `urls` 里的旧地址，把它移入 `legacyUrls`；若该域名曾出现在 ptpp 中而未出现在 `urls` 中，必须补进 `legacyUrls`（`types/site.ts:88-96`）。
- **favicon**（`types/site.ts:98-106`）：可写完整 `https://.../favicon.ico`、`./<name>.png`（`public/icons/site/` 下的文件）或 `data:image/...`；若 `public/icons/site/` 已存在 `{id}.{png,ico,svg}` 则无需声明。
- **isDead**：只在站点彻底死亡、无恢复可能且经用户确认时写 `isDead: true`（用户明确要求按 `isDead` 处理也可）；临时不可用、仅第三方面板标 `down` 或 Jackett 单方面移除，不要直接写进 metadata（`types/site.ts:108-115`）。既有站点标记停运时**保留 `levelRequirements`，其余原配置改为注释而非删除**，详见下文「对原来使用的站点标记 `isDead`」。
- **prettier**：printWidth 120、分号、trailing comma all（根 `package.json` 的 prettier 配置）。
- **`userInfo.process[*]` 的字段声明按层分工**（`types/site.ts:355-363`）：每步要取的字段是 `[...fields, ...Object.keys(selectors)]`，二选一即可，不要两处都写。
  - **schema（`schemas/*.ts`）优先用 `process[*].fields`**：字段清单写在步骤里，具体选择器放在全局 `userInfo.selectors`；这样 definition 只需覆写选择器就能快速适配站点改版，不必重写请求流程（NexusPHP / Luminance / Gazelle 等引擎都是这个形态）。
  - **definition（`definitions/*.ts`）自己掌控 `process` 时优先用 `process[*].selectors`**：选择器的键本身就说明了「这次请求要取哪些内容」，字段与选择器不会各写一份而对不上（范例：`definitions/myanonamouse.ts`、`definitions/cgpeers.ts`）。
- **Unit3D 的 JSON API 站（`/api/torrents/filter`）额外约束**（细节见 [unit3d.md](references/engines/unit3d.md) 的「版本差异」「JSON API」两节）：
  - 分类参数是 `categories[]`（HTML 站是 `categoryIds[]`）；`responseType` 必须是 `json`，且 `search.selectors` 要整段按 `data[].attributes` 重写；
  - `freeleech` 是 0–100 的**免费比例**（任意整数），计费按 `1 - free/100` 现算，`freeleechFactorMap` 只覆盖五档；`featured` 只是首页精选，不影响计费（源码计费只看 `free` 与 `doubleup`）；
  - API 的 `uploader` 是字符串（`author` 写 `["uploader", "attributes.uploader"]`），`imdbId` 会被 `(int)` 强转（高级检索要先剥 `tt`）；
  - `/api/user` 仅 9.0.0+ 存在，且只有 10 个字段（没有注册时间 / 做种体积 / 平均做种 / 发布数），8.x 只能走 HTML 资料页；
  - 默认 `rows` 只覆盖 7.0.0+ 的 `torrent-search--list__results` 结构，6.x 站点要补 `table.data-table > tbody > tr` 候选。
- 若同时修改了公共类型/schema，必须同步检查其余定义文件是否受影响（`definitions/` 下 415 个定义文件、11 个 schema）。

## 对原来使用的站点标记 `isDead`

当既有站点确认永久关闭，或用户明确要求把已有定义按 `isDead` 处理时，**不要直接把定义精简到只剩身份字段，也不要直接删除原来的搜索 / 用户信息 / 分类等配置**；按以下方式做可逆停运改造：

1. **前置确认**：只有站点彻底死亡、无恢复可能，且用户明确确认（或直接指示按 `isDead` 处理）才标记。`savept.icu` 的 `down` / 病危、Jackett 单方面移除、临时 502 / 超时都只是证据，不能单独作为 `isDead` 依据；证据不足时只报告、不落盘。
2. **保留身份与等级字段**：保留原有 `version`、`lang`、`id`、`name`、`aka`、`description`、`tags`、`timezoneOffset`、`collaborator`、`type`、`schema`、`urls` 等身份字段；**`levelRequirements`（用户等级阶梯）保持为活动配置，原样保留，不注释、不删减**。
3. **其余配置改为注释保留**：在身份字段后、等级字段前写 `isDead: true`，其余配置全部用注释保留而非删除：
   - `...SchemaMetadata` 改为 `// ...SchemaMetadata`；
   - `category`、`search`、`userInfo`、`list`、`detail`、`userInputSettingMeta` 等整块用 `/* ... */` 包起来；
   - 自定义 `default class` / helper 若只服务这些停用配置，也按注释保留（不可行时至少停用并说明）；
   - 仅被注释块使用的 import 也改为注释，避免未使用导入；身份字段与 `levelRequirements` 仍使用的 import 保留；
   - 例：`definitions/hdbao.ts`（2026-12-26）—— 保留 `schema: "NexusPHP"`、`urls`、`isDead: true` 与完整 `levelRequirements`，`category`、`SchemaMetadata` 及对应 import 改为注释。
4. **头注与来源引用**：若原 `@JackettDefinitions` 页面已被移除（404），不要再保留失效链接；改为 `@JackettIssue` / `@JackettRemoval`（完整 GitHub 直链），保留 `@PDSDefinitions` / `@PTPPDefinitions` 等历史来源；写清关闭 / 移除依据（日期、savept 状态、用户确认等）。
5. **校验**：运行站点检查。`isDead` 提示可能建议「注释或删除其后的全部配置项」，保留 `levelRequirements` 与注释配置属于符合本约定的例外；确认无未使用 import、类型检查通过。

简言之：**身份字段 + `isDead: true` + 保留 `levelRequirements`；其余原配置全部注释保留。**

## 站点「复活 / 改名」：先证明它就是我方已有定义

收到「站点复活了，换成了新域名」这类报告时，**默认不要新建定义文件**，先做两步：

1. **按站点身份找既有定义**：用中文名/英文名 grep 一遍 `definitions/`，再核对 `name` 与 `aka`（旧域名、旧缩写通常都沉淀在 `aka` 里）。2026-12 实例：issue「樱花已复活」给出的新域是 `pt.yinghuapt.top`，按 host 查无结果；但既有定义 `yinguskg` 的 `aka` 里就有 `ying.us.kg` —— 它正是「樱花」，不是新站。
2. **域名归属反查**：新域名是否已被**另一个**定义的 `urls` 占用（rot13 还原后比较主域）。若已占用，说明这是「两个不同站点」或「第三方库张冠李戴」，**不得**因为域名能打开就下复活结论（2026-12 实例：`lemonhd.net` 属于 `lemonhdnet`「柠檬不甜」，与已停运的 `lemonhd`「柠檬不酸」是两个站）。

确认是同一站点后，按这个顺序改：旧域移入 `legacyUrls` → 撤销 `isDead` → 补站点真实图标（若原来声明的是 `_default_nexusphp.png` 这类默认图）→ 在注释里写明 issue 编号与实测证据（状态码、页面标题、引擎特征）。

## `replaces` 字段：暂不实现（2026-12-06 决策）

Jackett 的 `replaces` 是**站点身份别名表**（旧 id 与旧域名混写），运行期只做两件事：把用户旧的 `oldId.json` 配置改名为 `newId.json`、把旧 id 解析到新定义并给出「已改名」警告。**我方暂不实现**：

- 它的全部价值是「定义文件名变更时迁移用户数据」，而我方历史上几乎都沿用同一 id（旧名放 `aka`），需求极低。
- 真要实现，影响面是 **6 个存储键、12 处引用点**：`metadata.sites` / `metadata.lastUserInfo` / `metadata.solutions[*].solutions[*].siteId`（嵌套两层）/ `metadata.downloaders[*].excludedSites` / `metadata.siteHostMap` 与 `siteNameMap`（派生缓存）/ `userInfo[siteId]`（历史数据，断了补不回来）/ `searchResultSnapshot` 的 `searchResult[].site` 与 `searchPlan[*].siteId` / `keepUploadTask[*].site` / `torrentFavorite` 的 **key**（`${site}-${id}` 把站点嵌进了键，只改字段等于没迁）。
- 仓库**没有存储迁移框架**（`extStorage` 只是 `chrome.storage.local` 的薄封装），还需自己保证幂等、处理「新旧 id 都有数据」的合并冲突、处理 `sites[id].url` 可能是失效旧域、以及「删旧键」这个不可逆操作要配备份与保留期。

因此**不要为了某个站点的域名变化去提 `replaces`**；确有必要改定义 id 时，先与用户确认范围，并把上面这份影响面当 checklist。

## 按需读取

| 场景                                                                                            | 读取                                                                                             |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 从零新增一个站点、想知道完整流程与交付前检查                                                    | [references/workflow.md](references/workflow.md)                                                 |
| 不确定 `ISiteMetadata` 各字段的含义、默认值与约束                                               | [references/metadata-fields.md](references/metadata-fields.md)                                   |
| 写 selectors、filters、category、searchEntry、userInfo process                                  | [references/selectors-and-filters.md](references/selectors-and-filters.md)                       |
| 排查"搜不到/解析为空/提示未登录/结果字段错误"                                                   | [references/debugging.md](references/debugging.md)                                               |
| 目标站点是 NexusPHP 系（国内 HDSky/OurBits 类结构）                                             | [references/engines/nexusphp.md](references/engines/nexusphp.md)                                 |
| 目标站点是 Unit3D 系（含 `/api/torrents/filter` 的 API-only 站、6.x / 7.x+ 列表布局与版本差异） | [references/engines/unit3d.md](references/engines/unit3d.md)                                     |
| 目标站点是 Gazelle 系（音乐 tracker，网页解析）                                                 | [references/engines/gazelle.md](references/engines/gazelle.md)                                   |
| 目标站点是 Gazelle 的 JSON API 变体                                                             | [references/engines/gazelle-json-api.md](references/engines/gazelle-json-api.md)                 |
| 目标站点属于 AvistaZ 网络（AvistaZ/AsiaTorrents/CinemaZ/PrivateHD 等）                          | [references/engines/avistaz-network.md](references/engines/avistaz-network.md)                   |
| 目标站点是 Luminance 引擎                                                                       | [references/engines/luminance.md](references/engines/luminance.md)                               |
| 目标站点是 Rartracker 引擎                                                                      | [references/engines/rartracker.md](references/engines/rartracker.md)                             |
| 目标站点是 TCG 引擎                                                                             | [references/engines/tcg.md](references/engines/tcg.md)                                           |
| 目标站点搜索走 Torznab API（Jackett/Prowlarr 协议），或需要 apikey 注入 / XML error 翻译        | [references/engines/torznab.md](references/engines/torznab.md)                                   |
| 私有站但没有现成引擎，直接用私有站模板                                                          | [references/engines/abstract-private-site.md](references/engines/abstract-private-site.md)       |
| 目标站点是 SunnyPT（接口驱动站）                                                                | [references/sites/sunnypt.md](references/sites/sunnypt.md)                                       |
| 公共 BT 站（type: "public"）与基类提供的通用能力                                                | [references/engines/abstract-bittorrent-site.md](references/engines/abstract-bittorrent-site.md) |

## 静态校验

站点定义的结构与正则校验已内置进 `pnpm check`（实现：`vite/scripts/checkSiteDefinition.ts`），**不需要单独跑脚本，也不在构建里跑**：

```bash
pnpm check                                   # = vue-tsc --noEmit && 站点定义全量校验
pnpm check:site-definition                   # 只跑站点定义校验（全量）
pnpm check:site-definition src/packages/site/definitions/<id>.ts   # 只校验指定文件（会列出它的提示）
```

守卫检查：文件名与 `id` 是否一致、`id` 是否合法且不与其他定义重复、必填字段是否齐全、`type` 取值、`urls` 是否非空且可 rot13 还原、**成人站点（`tags` 含 `成人`/`XXX`/`Adult`）的 `urls` / `legacyUrls` / `trackerUrls` 是否全部 rot13、以及文件里是否还有本站域名的其它明文地址**、`timezoneOffset` 格式、`category` 的 key 是否重复、`levelRequirements` 的 id 是否重复或非递增、以及**所有会被 `new RegExp(pattern, "i")` 编译的 pattern 字段（`urlPattern` / `excludeUrlPattern` / `urlPatterns` / `refreshHeaderPattern` / `officialGroupPattern`）里的字符串能否编译**；并对 `schema` 命名、version 口径、明文 http 给出警告。

**错误（error）会让命令以非 0 退出（`pnpm check` 随之失败）；警告与提示不影响退出码。** 它只做静态结构检查，**不能替代**真机运行验证。

## 交付前检查清单

- [ ] `id` 与文件名一致，且只含小写字母与数字
- [ ] `version` 与同引擎既有文件取值一致（新增站点通常为 `1`）
- [ ] `urls` 至少一项，首个为默认地址，可用 https 就用 https；旧域名进了 `legacyUrls`
- [ ] 若 `tags` 含 `成人` / `XXX` / `Adult`：`urls` / `legacyUrls` / `trackerUrls` 全部是 rot13，且文件里没有本站域名的其它明文地址（`favicon` / `Origin` / `Referer` / 绝对 URL 都要处理掉）
- [ ] `type` 与 `schema` 匹配；`schema` 若填的是 `schemas/` 里没有的名字，则该文件必须导出 `default class` 承载它
- [ ] 展开了 `...SchemaMetadata`（而不是手抄引擎默认值），只额外写与默认不同的部分
- [ ] `category` 的每个 key 在站点内唯一，value 与站点真实分类一致
- [ ] `userInfo.process[*]` 的字段声明符合分层约定：definition 侧用 `selectors`（键即字段清单），没有和 `fields` 重复声明；覆写引擎步骤时展开了 `...SchemaMetadata.userInfo!.process![n]`
- [ ] 所有选择器/接口路径都有真实依据，没有猜测值
- [ ] 若是「复活 / 改名」：已确认它就是既有定义（name/aka 命中）、新域未被其它定义占用、旧域进了 `legacyUrls`、`isDead` 已撤销
- [ ] 若为既有站点标记 `isDead`：保留身份字段和 `levelRequirements`；其余原配置用注释保留（不要直接删除），失效的 `@JackettDefinitions` 换成 `@JackettIssue` / `@JackettRemoval` 并写明依据
- [ ] Unit3D JSON API 站：分类用 `categories`、`author` 取字符串 `uploader`、`freeleech` 按 `1 − free/100` 计费、`featured` 只做徽章；`/api/user` 只用于 9.0.0+ 站点
- [ ] Unit3D 列表行选择器与站点版本匹配（6.x 的 `div.data-table-wrapper > table.data-table` 需要 `table.data-table > tbody > tr` 候选）
- [ ] Torznab 站：`schema: "Torznab"` 由 definition 显式声明（`schemas/Torznab.ts` 的 `SchemaMetadata` 不含 `schema`——Torznab 是通用 API 协议而非站点架构，缺省会按 `type` 回落基类）；主架构为其它引擎的站只复用 helper 不换继承；`size` 已由 `parseTorznabSize` 兼容纯字节/带单位两种口径（只有 `<size>` 元素型 feed 才需覆写）；category 的数字→名称映射必须用 `torznabCategoryName` 覆写（默认只给数字 id），取第一个/最后一个已核对；错误响应是 HTTP 200 + 根级 `<error>`（引擎已翻译，勿只看状态码）
- [ ] `pnpm check` 通过（含站点定义的结构与 pattern 编译校验）
- [ ] 若覆写了类方法，确认签名与基类一致（`override` 关键字、参数个数与类型）

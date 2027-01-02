<p align="center">
  <img alt="Logo" width="100" src="./public/icons/logo/128.png?raw=true">
</p>

<p align="center">
    <a href="../../releases?include_prereleases/latest" title="GitHub Releases"><img src="https://img.shields.io/github/v/release/pt-plugins/PT-depiler.svg?include_prereleases"></a>
    <a href="../../releases" title="GitHub Download"><img src="https://img.shields.io/github/downloads/pt-plugins/PT-depiler/total.svg?label=Downloads"></a>
    <img src="https://img.shields.io/badge/Used-TypeScript%20Vue-blue.svg">
    <a href="./LICENSE" title="GitHub license"><img src="https://img.shields.io/github/license/pt-plugins/PT-depiler.svg?label=License" alt="GitHub license"/></a>
    <a href="https://t.me/joinchat/NZ9NCxPKXyby8f35rn_QTw"><img src="https://img.shields.io/badge/Telegram-Chat-blue.svg?logo=telegram" alt="Telegram"/></a>
</p>

### 🚀 关于 Introduction

PT-depiler 是在原 [PT-Plugin-Plus](https://github.com/pt-plugins/PT-Plugin-Plus) 基础上，
基于浏览器最新的 [Manifest v3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3) 标准开发的一款浏览器插件（Web Extensions），
一个可以提升 PT 站点使用效率的工具。

适用于各 PT 站，可使下载种子等各项操作变化更简单、快捷。配合下载服务器（如 Transmission、qBittorrent 等），可一键下载指定的种子。

### 🖥️ 功能 Features

- **多站点支持**：兼容 NexusPHP、Unit3D、Gazelle、Torznab 等多种站点框架，覆盖 PT 站与公开 BT 站，提供聚合搜索相同关键字的种子、批量下载等功能（支持站点列表见：[PT Site Status](https://pt-plugins.github.io/monitor/)）
- **智能搜索**：增强搜索功能，支持多站点同时搜索并合并结果，展示种子封面，并可将搜索结果保存为快照
- **地址栏快速搜索**：在浏览器地址栏中输入 `ptd` 后按 Tab 键即可快速调用智能搜索功能
- **下载器集成**：支持 qBittorrent、Transmission、Deluge、ruTorrent、Aria2、Flood、uTorrent、Synology Download Station 等多种下载器，可设置保存路径、标签等参数，并保留下载历史记录
- **辅种检测**：对搜索结果进行辅种校验，将已有种子批量发送到下载器完成辅种
- **媒体服务器联动**：接入 Emby、Jellyfin、飞牛影视（fnOS）、绿联影视（UGREEN）、Plex，浏览媒体库并直接搜索站点上的同款资源
- **极空间影视联动**：适配极空间影视（ZSpace）媒体服务器，支持浏览媒体库并搜索同款资源
- **种子收藏**：将种子收藏到本地（支持分类与备注），可等到站免等活动时集中推送到下载器
- **用户信息管理**：集中显示和管理各站点的用户信息和统计数据，并提供数据图表、历史时间轴与数据导出
- **备份服务器管理**：集成 WebDAV、Gist、CookieCloud、Google Drive、DropBox、OWSS、S3 兼容存储、Backblaze B2 等备份服务，支持定时备份与备份保留策略
- **社交站点信息**：关联 IMDb、TMDB、Douban、Bangumi、AniDB、TVMaze，补充影视与动画的元数据
- **原生通信桥**：可选安装 [ptd-cli](https://github.com/pt-plugins/ptd-cli) 后，允许本地命令行工具读取扩展数据（站点配置、搜索结果、下载历史等）
- 更多功能请参考 [Wiki](../../wiki)

### 🔧 安装 Installation

#### 1. 从各个浏览器的扩展商店安装

在各主流浏览器的扩展商店中均已上架 PT-Depiler，您可以直接前往对应的扩展商店搜索 "PT-Depiler" 进行安装，或点击表格状态列的徽标图片直接跳转到对应的扩展商店页面进行安装。PT-Depiler 基于 Manifest v3 开发，需要 Chrome（含 Edge 等 Chromium 系浏览器）**140 及以上**，或 Firefox **133 及以上** 版本。

|          浏览器           | 状态                                                                                                                                                                                                                                                                                                                                |
|:----------------------:|:----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
|    Chrome Web Store    | [![Google Chrome](https://img.shields.io/chrome-web-store/v/iloddidemhbedaopmipajgclofjocogb.svg?label=Google%20Chrome)](https://chromewebstore.google.com/detail/pt-depiler/iloddidemhbedaopmipajgclofjocogb)                                                                                                                    | 
|    Firefox Add-ons     | [![Mozilla Firefox](https://img.shields.io/amo/v/pt-depiler.svg?label=Mozilla%20Firefox)](https://addons.mozilla.org/zh-CN/firefox/addon/pt-depiler/)                                                                                                                                                                             | 
| Microsoft Edge Add-ons | [![Microsoft Edge](https://img.shields.io/badge/dynamic/json?label=Edge%20Addons&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2FAddons%2Fgetproductdetailsbycrxid%2Fkbijhmckhndmeckonoikakdfdlbnlkde)](https://microsoftedge.microsoft.com/addons/detail/pt-depiler/kbijhmckhndmeckonoikakdfdlbnlkde) |

> [!NOTE]
> **关于 Chrome Web Store 的状态徽标**
>
> PT-Depiler 在 Chrome Web Store 中被标记为**成人内容（Mature content）**，由此带来两点影响：
>
> 1. 商店详情页**必须登录 Google 账号后**才能访问，匿名访问只会被引导到登录页；
> 2. shields.io 的 `chrome-web-store` 系列徽标（版本号、评分、安装量等）通过匿名抓取该页面取数，
>    因此现在只能返回 `not found`，无法再显示真实状态。
>
> 但上表 Chrome 一栏点击 **状态徽标** 仍可跳转到对应商店页面，请 **登录 Google 账号** 后获取。

#### 2. 从 Github Action 或者 Release 中获取并安装

[![Build Action Release](../../actions/workflows/action_build.yml/badge.svg)](../../actions/workflows/action_build.yml)

我们使用 Github Action 自动构建了基于 master 分支的最新版本，你可以在 [Github Action](../../actions/workflows/action_build.yml)
或者 [Release](../../releases) 页面中下载最新的版本。

#### 3. 从源码构建

请预先准备好 [Git](https://git-scm.com/) 、 [Node.js](https://nodejs.org/en)（**23.7 及以上**）和 [pnpm](https://pnpm.io/) 环境（本项目要求 **pnpm v12 及以上**，版本以 `package.json` 的 `packageManager` 字段为准）。
建议使用 [VSCode](https://code.visualstudio.com/) 或 [WebStorm](https://www.jetbrains.com/webstorm/) 作为开发工具。

```bash
git clone https://github.com/pt-plugins/PT-depiler
cd PT-depiler
pnpm install
# pnpm dev
pnpm build:dist    # or pnpm build:dist-firefox
```

### 📝 改动说明 Changelog

PT-Depiler 并不是对 PT-Plugin-Plus 的简单移植，而是对其进行了全面的重构和改进，以获得更好的使用体验。

> 目前， PT-Depiler 仅支持**已适配站点**的 PTPP 历史用户数据迁移。
> 请勿将 [PT-Plugin-Plus](https://github.com/pt-plugins/PT-Plugin-Plus) 或者 [PT 助手](https://github.com/ronggang/PT-Plugin) 的配置文件直接导入 PT-Depiler。

更新记录请见： [CHANGELOG.md](./CHANGELOG.md)（0.0.5 之后版本的更新记录见 [Releases](../../releases)）

### 💁‍♂️ 贡献 Contributors

✨ 欢迎 Star & 提 Issue，共同完善 PT-Depiler！ 有兴趣贡献的开发者请阅读[行为准则](./CODE_OF_CONDUCT.md)，提交代码前请先运行 `pnpm check`（类型检查、站点定义校验与图标校验）。

> 请不要在 Issue 中提出一般性问题。Issue 仅用于报告错误、提出改进建议或请求新功能。

我们还有一个 [help wanted](../../labels/%22help%20wanted%22) 的问题列表，您可能会感兴趣。

![Alt](https://repobeats.axiom.co/api/embed/9d98187b3a4c57e8c3a7087ff45d61bc03741af0.svg "Repobeats analytics image")

### 🔒 隐私权保护政策 Privacy Policy

PT-Depiler 不含任何统计、埋点或遥测代码，您的数据默认仅保存在本机浏览器中。详细的数据处理说明（收集范围、使用方式、存储位置、共享对象、保留期限与联系渠道）请见 [隐私权保护政策](./privacy-statement.md)。

### 📝 许可证 License

PT-Depiler 是一个开源项目，遵循 [MIT 许可证](http://opensource.org/licenses/MIT)

Copyright (c) 2020-present [pt-plugins](https://github.com/pt-plugins)

## Star History

<a href="https://www.star-history.com/?repos=pt-plugins%2FPT-depiler&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=pt-plugins/PT-depiler&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=pt-plugins/PT-depiler&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=pt-plugins/PT-depiler&type=date&legend=top-left" />
 </picture>
</a>

特别感谢以下所有为本项目做出贡献的人 😍！

[![Contributors](https://contrib.rocks/image?repo=pt-plugins/PT-depiler)](../../graphs/contributors)

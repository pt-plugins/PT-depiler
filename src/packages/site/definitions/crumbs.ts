/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/Crumbs.cs
 * @YataDefinitions https://github.com/Yata-Dash/Yata-Dash/blob/main/defs/trackers/crumbs.json
 *
 * Crumbs —— Gazelle JSON API 架构的私有音乐 PT 站（en-US，API-only）。
 *
 * 2026-12-20 核对：
 *  - 首页 https://crumbs.wtf/ 为欢迎页，`<html lang="en">`，`/login.php` 是标准 Gazelle 登录表单；
 *    `/register.php` 显示「Registration Closed / invite-only」。
 *  - 站点 robots.txt（Cloudflare Content-Signal）禁止搜索/抓取（`search=no`、`Allow` 仅 index/login/register），
 *    Yata 亦注明 `API only, probed 2026-12-16; scraping is not approved.`；不能做 HTML 抓取。
 *  - API 入口为 `/ajax.php?action=index|browse|user|class_progress`，鉴权头为 `Authorization: token <API Key>`；
 *    带 `Bearer` 会被拒绝（`invalid authorization type, must be "token"`）。API Key 在站点
 *    Settings → Access Settings → Create a new token 生成（长 116，见 Jackett `Crumbs.cs`）。
 *  - 字段映射取自 Yata：`index.userstats.bonusPoints` → bonus、`index.userstats.tokens` → fl_tokens、
 *    `index.notifications.messages/notifications` → 未读消息/通知、`class_progress.actual` → real_uploaded、
 *    `class_progress.hnr.warnings` → hit_and_runs；无 community_stats / 无做种体积（`api_stats_omit: ["seed_size"]`）。
 *  - 规则：`min_ratio 0.6`、`min_seed_days 14`、`hit_and_runs_are_current: true`；Jackett 的 `MinimumSeedTime`
 *    为 14 天（1209600 秒），与 Yata 一致。
 *
 * 用户等级取自 Yata groups 的常规阶梯 Crumb → Power User → Elite → Super User → Veteran → Legend；
 * 其中 `min_real_uploaded`（真实上传）对应我方 `trueUploaded`，**不包含购买的上传额度**（站点备注
 * “Bought upload credit doesn't count.”），`min_age` 对应 `interval`。Staff allocated 组（Donor/VIP/版主等）
 * 以 vip/manager 组记录。因注册已关闭且无有效 API Key，未能对照站内 Classes 页面复核数值门槛。
 */
import type { AxiosRequestConfig, AxiosResponse } from "axios";

import GazelleJSONAPI, { type jsonResponse, SchemaMetadata } from "../schemas/GazelleJSONAPI.ts";
import { EResultParseStatus, NeedLoginError, NoUserInputError, type ISiteMetadata, type IUserInfo } from "../types";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "crumbs",
  name: "Crumbs",
  description: "Crumbs is a Private Torrent Tracker for MUSIC",
  tags: ["音乐"],

  type: "private",
  schema: "GazelleJSONAPI",

  urls: ["https://crumbs.wtf/"],

  userInputSettingMeta: [
    {
      name: "apiKey",
      label: "API Key",
      hint: "在站点 Settings → Access Settings → Create a new token 生成 API Key 并填入此处；搜索与用户信息均使用该 Key",
      required: true,
    },
  ],

  levelRequirements: [
    {
      id: 1,
      name: "Crumb",
      privilege: "高级搜索与 Top 10；给发布投票；参与 wiki 编辑；为发布添加艺术家",
    },
    {
      id: 2,
      name: "Power User",
      interval: "P2W",
      trueUploaded: "250GiB",
      ratio: 1.05,
      privilege: "可创建求种；创建/管理/订阅合集；个人合集；种子通知；收藏发布；发起论坛投票；ZIP 打包下载种子",
    },
    {
      id: 3,
      name: "Elite",
      interval: "P4W",
      trueUploaded: "500GiB",
      ratio: 1.05,
      privilege: "高级 Top 10 统计；可编辑发布信息（含未识别发布）；重命名个人合集；可移除错误标签",
    },
    {
      id: 4,
      name: "Super User",
      interval: "P8W",
      trueUploaded: "1TiB",
      ratio: 1.05,
    },
    {
      id: 5,
      name: "Veteran",
      interval: "P15W",
      trueUploaded: "2.5TiB",
      ratio: 1.1,
    },
    {
      id: 6,
      name: "Legend",
      interval: "P30W",
      trueUploaded: "5TiB",
      ratio: 1.15,
    },
    {
      id: 100,
      groupType: "vip",
      name: "Donor",
      privilege: "捐赠者，独立于常规等级阶梯",
    },
    {
      id: 101,
      groupType: "vip",
      name: "VIP",
      privilege: "VIP（贵宾），独立于常规等级阶梯",
    },
    {
      id: 200,
      groupType: "manager",
      name: "Forum Moderator",
      privilege: "论坛版主（Staff allocated）",
    },
    {
      id: 201,
      groupType: "manager",
      name: "Moderator",
      privilege: "版主（Staff allocated）",
    },
    {
      id: 202,
      groupType: "manager",
      name: "Developer",
      privilege: "开发者（Staff allocated）",
    },
    {
      id: 203,
      groupType: "manager",
      name: "Administrator",
      privilege: "管理员（Staff allocated）",
    },
    {
      id: 204,
      groupType: "manager",
      name: "Sysop",
      privilege: "站点维护者（Staff allocated）",
    },
  ],
};

export default class Crumbs extends GazelleJSONAPI {
  public override async request<T>(
    axiosConfig: AxiosRequestConfig,
    checkLogin: boolean = true,
  ): Promise<AxiosResponse<T>> {
    // Crumbs 仅允许 API 访问：所有 /ajax.php 请求都附带 `Authorization: token <API Key>`
    if ((axiosConfig.url ?? "").includes("/ajax.php")) {
      const apiKey = this.userConfig.inputSetting?.apiKey?.trim();
      if (!apiKey) {
        throw new NoUserInputError("API Key");
      }

      axiosConfig.headers = {
        ...axiosConfig.headers,
        Authorization: `token ${apiKey}`,
        Accept: "application/json",
      };
    }

    return super.request<T>(axiosConfig, checkLogin);
  }

  /**
   * `/ajax.php?action=class_progress`：
   *  - response.actual 为真实上传量（字节数/可读字符串）→ trueUploaded
   *  - response.hnr.warnings 为当前未完成 H&R 数 → hnrUnsatisfied
   * 该接口仅作补充，失败不影响 index/user 已取得的数据。
   */
  protected async getClassProgress(): Promise<Partial<IUserInfo>> {
    await this.sleepAction(this.metadata.userInfo?.requestDelay);
    try {
      const { data } = await this.request<jsonResponse>({
        url: "/ajax.php",
        params: { action: "class_progress" },
        responseType: "json",
      });
      const body = this.fixJsonEnvelope(data);
      if (body.status !== "success" || !body.response) {
        return {};
      }

      return this.getFieldsData(
        body,
        {
          trueUploaded: { selector: "response.actual", filters: [{ name: "parseSize" }] },
          hnrUnsatisfied: { selector: "response.hnr.warnings", filters: [{ name: "parseNumber" }] },
        },
        ["trueUploaded", "hnrUnsatisfied"],
      ) as Partial<IUserInfo>;
    } catch (error) {
      console.debug("[PTD] site 'crumbs' getClassProgress failed:", error);
      return {};
    }
  }

  public override async getUserInfoResult(_lastUserInfo: Partial<IUserInfo> = {}): Promise<IUserInfo> {
    const flushUserInfo: IUserInfo = {
      status: EResultParseStatus.unknownError,
      updateAt: +new Date(),
      site: this.metadata.id,
    };

    if (!this.allowQueryUserInfo) {
      flushUserInfo.status = EResultParseStatus.passParse;
      return flushUserInfo;
    }

    try {
      // 1. action=index：用户名、等级、上传/下载/ratio、bonus 等
      Object.assign(flushUserInfo, await this.getUserBaseInfo());

      if (flushUserInfo.id) {
        // 2. action=user&id=：joinTime / seeding / uploads / invited / lastAccessAt 等
        Object.assign(flushUserInfo, await this.getUserExtendInfo(Number(flushUserInfo.id)));

        // 3. action=class_progress：真实上传量与当前 H&R 数（无 community_stats / 无做种体积）
        Object.assign(flushUserInfo, await this.getClassProgress());
      }

      if (this.metadata.levelRequirements && flushUserInfo.levelName && typeof flushUserInfo.levelId === "undefined") {
        flushUserInfo.levelId = this.guessUserLevelId(flushUserInfo);
      }

      flushUserInfo.status = EResultParseStatus.success;
    } catch (error) {
      flushUserInfo.status = EResultParseStatus.parseError;
      if (error instanceof NeedLoginError) {
        flushUserInfo.status = EResultParseStatus.needLogin;
      } else if (error instanceof NoUserInputError) {
        flushUserInfo.status = EResultParseStatus.noUserInput;
      }
    }

    return flushUserInfo;
  }
}

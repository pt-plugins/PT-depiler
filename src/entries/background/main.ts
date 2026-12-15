import { onMessage } from "@/messages.ts";
import { fixAllStoredUserInfo } from "./utils/fixer.ts";

// 副作用导入：base 先注册，其余 utils 随后（storage.ts 也会被 base.ts 依赖先行加载）
import "./utils/base.ts";
import "./utils/storage.ts";
import "./utils/cookies.ts";
import "./utils/offscreen.ts";
import "./utils/contextMenus.ts";
import "./utils/omnibox.ts";
import "./utils/alarms.ts";
import "./utils/webRequest.ts";
import "./utils/nativeMessaging.ts";

// 监听 点击图标 事件
chrome.action.onClicked.addListener(async () => {
  await chrome.runtime.openOptionsPage();
});

chrome.runtime.onInstalled.addListener(() => {
  console.debug("[PTD] Installed!");

  // 修复存储中的坏数据
  fixAllStoredUserInfo().catch(() => {});
});

onMessage("ping", async ({ data }) => {
  console.log("ping", data);
  return data ?? "pong";
});

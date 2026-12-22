"use client";

import { useEffect } from "react";

import { readPush } from "@/lib/push";

const KEY = "giapha_push_synced";

/** Mỗi lần mở web một lần: thiết bị đã bật thông báo thì gắn lại vào phiên đăng nhập hiện tại. */
export function PushSync() {
  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    if (sessionStorage.getItem(KEY)) return;
    sessionStorage.setItem(KEY, "1");
    readPush().catch(() => sessionStorage.removeItem(KEY));
  }, []);
  return null;
}

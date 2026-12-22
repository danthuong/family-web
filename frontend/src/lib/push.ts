import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/** Bật/tắt thông báo đẩy trên thiết bị đang dùng. Phần nhận tin nằm ở public/sw.js. */

export type PushState =
  | "unsupported" // trình duyệt không hỗ trợ
  | "ios-install" // iPhone/iPad: phải thêm vào màn hình chính trước
  | "not-configured" // máy chủ chưa đặt VAPID_PRIVATE_KEY
  | "denied" // người dùng đã chặn trong trình duyệt
  | "off"
  | "on";

function isIos(): boolean {
  // iPadOS tự xưng là Mac nhưng có cảm ứng.
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);
}

function isInstalled(): boolean {
  return matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function current(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function serverKey(): Promise<string | null> {
  const { data, error } = await api.GET("/api/notifications/push");
  if (error || !data) throw new Error("Không kết nối được máy chủ. Hãy thử lại.");
  return data.public_key;
}

function toBytes(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(sub: PushSubscription, key: string): boolean {
  const used = sub.options.applicationServerKey;
  if (!used) return true;
  const a = new Uint8Array(used);
  const b = toBytes(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

async function send(sub: PushSubscription): Promise<void> {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await api.POST("/api/notifications/push/subscribe", {
    body: { endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" },
  });
  if (error) throw new Error(errorMessage(error));
}

/** Trạng thái của thiết bị này; nếu đang bật thì gửi lại địa chỉ cho máy chủ (phòng khi đã đăng nhập lại). */
export async function readPush(): Promise<PushState> {
  if (!supported()) return isIos() && !isInstalled() ? "ios-install" : "unsupported";
  const key = await serverKey();
  if (!key) return "not-configured";
  if (Notification.permission === "denied") return "denied";
  const sub = await current();
  if (!sub || Notification.permission !== "granted" || !sameKey(sub, key)) return "off";
  await send(sub);
  return "on";
}

/**
 * Xin địa chỉ nhận từ dịch vụ thông báo của hãng (Google, Microsoft, Apple, Mozilla).
 * Bước này không qua máy chủ của mình; hay hỏng tạm thời nên thử lại một lần.
 */
async function subscribe(reg: ServiceWorkerRegistration, key: string): Promise<PushSubscription> {
  const options = { userVisibleOnly: true, applicationServerKey: toBytes(key) };
  try {
    return await reg.pushManager.subscribe(options);
  } catch (first) {
    if (!(first instanceof DOMException) || first.name !== "AbortError") throw new Error(whyNot(first));
  }
  await new Promise((resolve) => setTimeout(resolve, 1500));
  try {
    return await reg.pushManager.subscribe(options);
  } catch (e) {
    throw new Error(whyNot(e));
  }
}

function whyNot(e: unknown): string {
  const code = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  let advice =
    "Trình duyệt không kết nối được dịch vụ thông báo của hãng. Hãy tắt VPN hoặc phần mềm chặn quảng cáo rồi thử lại, hoặc dùng trình duyệt khác.";
  if (e instanceof DOMException && e.name === "NotAllowedError") {
    advice = "Trình duyệt không cho bật thông báo. Nếu đang mở cửa sổ ẩn danh, hãy mở web ở cửa sổ thường rồi thử lại.";
  } else if ("brave" in navigator) {
    advice =
      "Brave đang tắt dịch vụ thông báo. Vào Cài đặt, mục Quyền riêng tư và bảo mật, bật “Use Google services for push messaging”, mở lại Brave rồi thử lại.";
  } else if (navigator.userAgent.includes("Edg/")) {
    advice =
      "Edge không kết nối được dịch vụ thông báo của Windows trên máy này. Hãy dùng cửa sổ thường (không phải InPrivate), tắt VPN, khởi động lại máy rồi thử lại. Nếu vẫn không được, hãy mở web bằng Chrome hoặc Firefox.";
  }
  return `${advice} (Mã lỗi: ${code})`;
}

/** Phải gọi ngay trong lúc bấm nút: trình duyệt chỉ cho hỏi quyền khi người dùng vừa bấm. */
export async function enablePush(): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const key = await serverKey();
  if (!key) return "not-configured";
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe(); // máy chủ đã đổi khoá
    sub = null;
  }
  sub ??= await subscribe(reg, key);
  await send(sub);
  return "on";
}

export async function disablePush(): Promise<void> {
  const sub = await current();
  if (!sub) return;
  await api.POST("/api/notifications/push/unsubscribe", { body: { endpoint: sub.endpoint } });
  await sub.unsubscribe();
}

/** Gửi thử rồi chờ xem thông báo có tới máy này không: true = đã tới, false = chờ 20 giây chưa thấy. */
export async function testPush(): Promise<boolean> {
  const sub = await current();
  if (!sub) throw new Error("Thiết bị này chưa bật thông báo.");
  // Chắc chắn phần nhận tin trên máy là bản mới (bản cũ không báo lại cho trang).
  await (await navigator.serviceWorker.getRegistration("/"))?.update().catch(() => {});
  let stop = () => {};
  const arrived = new Promise<boolean>((resolve) => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "push-shown" && e.data.tag === "test") resolve(true);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.startMessages();
    const timer = setTimeout(() => resolve(false), 20_000);
    stop = () => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  });
  try {
    const { error } = await api.POST("/api/notifications/push/test", { body: { endpoint: sub.endpoint } });
    if (error) throw new Error(errorMessage(error));
    return await arrived;
  } finally {
    stop();
  }
}

/** Trình duyệt đã nhận mà không thấy gì trên màn hình → hệ điều hành đang giấu thông báo. */
export function hiddenHelp(): string {
  const ua = navigator.userAgent;
  const browser = ua.includes("Edg/") ? "Microsoft Edge" : ua.includes("Firefox/") ? "Firefox" : ua.includes("Chrome/") ? "Google Chrome" : "trình duyệt";
  if (ua.includes("Windows"))
    return `Nếu không thấy gì ở góc dưới bên phải màn hình, Windows đang giấu thông báo. Mở Cài đặt của Windows, vào Hệ thống, Thông báo: bật Thông báo, tắt Không làm phiền, rồi bật ${browser} trong danh sách bên dưới.`;
  if (/Android/.test(ua)) return `Nếu không thấy gì, mở Cài đặt của điện thoại, vào Ứng dụng, ${browser}, Thông báo rồi bật lên. Kiểm tra cả chế độ Không làm phiền.`;
  if (/Mac/.test(ua) && navigator.maxTouchPoints < 2)
    return `Nếu không thấy gì, mở Cài đặt hệ thống của máy Mac, vào Thông báo, chọn ${browser} rồi bật lên. Kiểm tra cả chế độ Tập trung.`;
  return "Nếu không thấy gì, hãy mở Cài đặt của máy, vào mục Thông báo, bật cho web này và tắt chế độ Không làm phiền.";
}

/** Đăng xuất: máy dùng chung thì người sau không được nhận tin của người trước. */
export async function logout(): Promise<void> {
  const giveUp = new Promise<void>((resolve) => setTimeout(resolve, 3000));
  await Promise.race([disablePush().catch(() => {}), giveUp]);
  await api.POST("/api/auth/logout");
}

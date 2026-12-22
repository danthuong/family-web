// Service worker: chỉ nhận và hiện thông báo đẩy. Không lưu cache trang nào (dữ liệu gia phả là riêng tư).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    // Nội dung lạ: vẫn phải hiện thông báo (trình duyệt bắt buộc), dùng câu mặc định.
  }
  const show = async () => {
    await self.registration.showNotification(msg.title || "Gia phả dòng họ", {
      body: msg.body || "Có tin mới trong dòng họ.",
      tag: msg.tag || undefined,
      renotify: Boolean(msg.tag), // cùng loại thì thay cái cũ nhưng vẫn báo lại, không im lặng
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      lang: "vi",
      data: { url: msg.url || "/notifications" },
    });
    // Báo cho trang đang mở (nút "Gửi thử") biết là đã tới máy này.
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const page of pages) page.postMessage({ type: "push-shown", tag: msg.tag });
  };
  event.waitUntil(show());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = pages.find((c) => c.url === url);
      if (open) return open.focus();
      // Không đổi trang ở tab đang mở: người dùng có thể đang điền dở biểu mẫu.
      return self.clients.openWindow(url);
    })(),
  );
});

// Trình duyệt tự đổi địa chỉ nhận → báo lại cho máy chủ.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const key = event.oldSubscription?.options.applicationServerKey;
      const sub =
        event.newSubscription ||
        (key && (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })));
      if (!sub) return;
      const { endpoint, keys } = sub.toJSON();
      await fetch("/api/notifications/push/subscribe", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Protection": "1" },
        body: JSON.stringify({ endpoint, p256dh: keys.p256dh, auth: keys.auth }),
      });
    })(),
  );
});

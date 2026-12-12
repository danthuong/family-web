"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/** Cloudflare Turnstile — chỉ bật khi server đặt TURNSTILE_SITE_KEY. */
const SiteKey = createContext("");

export function TurnstileProvider({ siteKey, children }: { siteKey: string; children: React.ReactNode }) {
  return <SiteKey.Provider value={siteKey}>{children}</SiteKey.Provider>;
}

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  // Script chèn từ bundle đã có nonce → CSP 'strict-dynamic' cho phép.
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Không tải được Turnstile"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Dùng trong form: đặt `widget` trước nút gửi, gửi kèm `headers`, gọi `reset()` sau mỗi lần gửi
 * (mỗi token chỉ dùng được một lần).
 */
export function useTurnstile() {
  const siteKey = useContext(SiteKey);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey || !el) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !window.turnstile) return;
        widgetId.current = window.turnstile.render(el, {
          sitekey: siteKey,
          language: "vi",
          theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
          callback: (t: string) => {
            setToken(t);
            setFailed(false);
          },
          "expired-callback": () => setToken(null),
          "error-callback": () => {
            setToken(null);
            setFailed(true);
          },
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
      setToken(null);
    };
  }, [siteKey, el]);

  const reset = useCallback(() => {
    setToken(null);
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, []);

  return {
    ready: !siteKey || token !== null,
    headers: token ? { "X-Turnstile-Token": token } : undefined,
    reset,
    widget: siteKey ? (
      <div>
        <div ref={setEl} className="min-h-[65px]" />
        {failed && (
          <p className="mt-1 text-sm text-ink-soft">Không tải được bước kiểm tra chống bot. Kiểm tra mạng rồi tải lại trang.</p>
        )}
      </div>
    ) : null,
  };
}

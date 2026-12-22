import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIES } from "@/lib/constants";

// Trang không cần đăng nhập.
const PUBLIC_PATHS = ["/login", "/register", "/verify-email", "/forgot-password", "/reset-password", "/accept-invite"];

function buildCsp(nonce: string, host: string): string {
  const isDev = process.env.NODE_ENV === "development";
  // Bản build chạy thử trên máy (http://localhost) không có HTTPS: nếu bật upgrade-insecure-requests,
  // trình duyệt đổi link ảnh sau chuyển hướng sang https và ảnh không tải được.
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Thuộc tính style inline (React Flow, next/font) cần 'unsafe-inline'; script vẫn bị khoá chặt.
    "style-src 'self' 'unsafe-inline'",
    // Ảnh từ R2 qua signed URL.
    "img-src 'self' blob: data: https://*.r2.cloudflarestorage.com",
    "font-src 'self'",
    "connect-src 'self' https://*.r2.cloudflarestorage.com",
    // Cloudflare Turnstile (chống bot ở trang đăng nhập/đăng ký) chạy trong iframe.
    "frame-src https://challenges.cloudflare.com",
    // Service worker nhận thông báo đẩy (public/sw.js); 'strict-dynamic' ở trên làm 'self' mất tác dụng.
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev || isLocal ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/**
 * - Gắn CSP có nonce cho mọi trang.
 * - Chưa có cookie phiên → chuyển về /login. Đây chỉ là chuyển hướng cho tiện;
 *   quyền thật sự do backend kiểm tra ở mọi API.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!isPublic && !SESSION_COOKIES.some((name) => request.cookies.has(name))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce, request.nextUrl.host);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // images/public: logo + ảnh trang đăng nhập, cần xem được trước khi đăng nhập.
      // sw.js, manifest, icons: trình duyệt tự tải không kèm cookie; không chứa dữ liệu gì của dòng họ.
      source: "/((?!api|_next/static|_next/image|images/public|icons/|sw.js|manifest.webmanifest|favicon.ico|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

// Tên cookie phiên do backend đặt (app/core/config.py → session_cookie_name):
// "__Host-session" ở production, "session" khi dev.
export const SESSION_COOKIES = ["__Host-session", "session"] as const;

// Header bắt buộc cho mọi request thay đổi dữ liệu (chống CSRF, xem backend core/middleware.py).
export const CSRF_HEADER = { "X-CSRF-Protection": "1" } as const;

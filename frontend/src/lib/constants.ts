// Tên cookie phiên do backend đặt (app/core/config.py → session_cookie_name):
// "__Host-session" ở production, "session" khi dev.
export const SESSION_COOKIES = ["__Host-session", "session"] as const;

// Header bắt buộc cho mọi request thay đổi dữ liệu (chống CSRF, xem backend core/middleware.py).
export const CSRF_HEADER = { "X-CSRF-Protection": "1" } as const;

// Tuỳ chọn hiển thị (không nhạy cảm, đọc được ở server để render đúng ngay lần đầu, không chớp màu).
export const THEME_COOKIE = "giapha_theme"; // "light" | "dark" | không có = tự động
export const TEXT_COOKIE = "giapha_text"; // "large" | không có = vừa
export type ThemePref = "light" | "dark" | "auto";
export type TextPref = "normal" | "large";

/** Phát trên window khi trang bắt đầu tan màu giữa Sáng và Tối. */
export const THEME_FADE_EVENT = "giapha:theme-fade";

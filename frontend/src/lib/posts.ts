import type { components } from "@/lib/api/schema";

export type PostCategory = components["schemas"]["PostCategory"];
export type PostSummary = components["schemas"]["PostSummary"];
export type PostOut = components["schemas"]["PostOut"];

export const CATEGORIES: { value: PostCategory; label: string }[] = [
  { value: "announcement", label: "Thông báo" },
  { value: "event", label: "Sự kiện" },
  { value: "news", label: "Tin tức" },
  { value: "celebration", label: "Tin vui" },
  { value: "obituary", label: "Tin buồn" },
  { value: "donation", label: "Công đức" },
  { value: "education", label: "Khuyến học" },
];

export function categoryLabel(c: PostCategory): string {
  return CATEGORIES.find((x) => x.value === c)?.label ?? c;
}

export function isCategory(v: unknown): v is PostCategory {
  return typeof v === "string" && CATEGORIES.some((c) => c.value === v);
}

const TZ = "Asia/Ho_Chi_Minh";
const longDate = new Intl.DateTimeFormat("vi-VN", { day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const monthYear = new Intl.DateTimeFormat("vi-VN", { month: "short", year: "numeric", timeZone: TZ });
const dayNum = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", timeZone: TZ });
const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long", timeZone: TZ });

/** "13 tháng 12, 2026" */
export function formatLongDate(value: string | null | undefined): string {
  return value ? longDate.format(new Date(value)) : "";
}

/** Ngày sự kiện (chuỗi YYYY-MM-DD, không múi giờ) → "Thứ Bảy, 20 tháng 1, 2027". */
export function formatEventDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(`${value}T12:00:00+07:00`);
  const w = weekday.format(d);
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${longDate.format(d)}`;
}

/** Cho dòng thời gian: { day: "05", month: "thg 12, 2026" }. */
export function timelineDate(value: string | null | undefined): { day: string; month: string } {
  if (!value) return { day: "—", month: "" };
  const d = new Date(value.length === 10 ? `${value}T12:00:00+07:00` : value);
  return { day: dayNum.format(d), month: monthYear.format(d) };
}

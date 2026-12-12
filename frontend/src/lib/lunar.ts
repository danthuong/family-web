import type { components } from "@/lib/api/schema";

export type MemorialOut = components["schemas"]["MemorialOut"];
export type TodayOut = components["schemas"]["TodayOut"];
export type RelationshipOut = components["schemas"]["RelationshipOut"];

/** "tháng Giêng", "tháng 5", "tháng Chạp". Không dùng "tháng Một" (tháng 11) vì dễ đọc nhầm thành tháng 1. */
export function lunarMonthName(m: number): string {
  return m === 1 ? "tháng Giêng" : m === 12 ? "tháng Chạp" : `tháng ${m}`;
}

/** "mùng 5 tháng Giêng" / "ngày 15 tháng Tám" */
export function lunarDayMonth(d: number, m: number): string {
  return `${d <= 10 ? "mùng" : "ngày"} ${d} ${lunarMonthName(m)}`;
}

/** Ngày "YYYY-MM-DD" từ API là ngày lịch (không có giờ) — đọc bằng UTC để không lệch múi giờ. */
function parseDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long", timeZone: "UTC" });
const monthYear = new Intl.DateTimeFormat("vi-VN", { month: "long", year: "numeric", timeZone: "UTC" });

export function solarParts(iso: string) {
  const d = parseDay(iso);
  return {
    day: d.getUTCDate(),
    month: d.getUTCMonth() + 1,
    year: d.getUTCFullYear(),
    weekday: weekday.format(d),
    monthKey: iso.slice(0, 7),
    monthLabel: monthYear.format(d),
  };
}

export function untilLabel(days: number): string {
  if (days === 0) return "Hôm nay";
  if (days === 1) return "Ngày mai";
  return `Còn ${days} ngày`;
}

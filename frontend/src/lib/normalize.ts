/**
 * Chuẩn hoá dữ liệu nhập phía trình duyệt — bản sao của backend/src/app/core/normalize.py
 * để báo lỗi và hiện trước giá trị sẽ lưu. Backend vẫn kiểm tra lại, đây chỉ là trợ giúp.
 */

/** 34 tỉnh/thành sau sáp nhập 2025 (Nghị quyết 202/2025/QH15). */
export const PROVINCES = [
  "TP Hà Nội", "TP Hải Phòng", "TP Huế", "TP Đà Nẵng", "TP Hồ Chí Minh", "TP Cần Thơ",
  "An Giang", "Bắc Ninh", "Cà Mau", "Cao Bằng", "Đắk Lắk", "Điện Biên", "Đồng Nai", "Đồng Tháp",
  "Gia Lai", "Hà Tĩnh", "Hưng Yên", "Khánh Hòa", "Lai Châu", "Lâm Đồng", "Lạng Sơn", "Lào Cai",
  "Nghệ An", "Ninh Bình", "Phú Thọ", "Quảng Ngãi", "Quảng Ninh", "Quảng Trị", "Sơn La", "Tây Ninh",
  "Thái Nguyên", "Thanh Hóa", "Tuyên Quang", "Vĩnh Long",
] as const;
export const ABROAD = "Nước ngoài";

const clean = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
const cap = (w: string) => (w ? w[0].toLocaleUpperCase("vi") + w.slice(1).toLocaleLowerCase("vi") : w);
const NAME_OK = /^\p{L}+(?:\.?[ \-']\p{L}+)*\.?$/u;

/** Lỗi của một tên (họ tên, tên húy, tên khác), hoặc null nếu hợp lệ / để trống. */
export function nameError(s: string): string | null {
  const v = clean(s);
  if (!v) return null;
  return NAME_OK.test(v) ? null : "Tên chỉ gồm chữ cái, dấu cách, dấu gạch nối (-) hoặc nháy đơn (').";
}

/** 'ĐÀO  minh tài' → 'Đào Minh Tài'. */
export function titleName(s: string): string {
  return clean(s)
    .split(" ")
    .map((w) => w.split("-").map(cap).join("-"))
    .join(" ");
}

/** Số điện thoại → dạng sẽ lưu, hoặc lỗi. Rỗng → { value: "" }. */
export function normalizePhone(s: string): { value?: string; error?: string } {
  const raw = clean(s);
  if (!raw) return { value: "" };
  if (/[^\d+\s.\-()]/.test(raw)) return { error: "Số điện thoại chỉ gồm chữ số (có thể có dấu +, cách, chấm, gạch)." };
  const plus = raw.startsWith("+") || raw.startsWith("00");
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);
  if (plus || (digits.startsWith("84") && (digits.length === 11 || digits.length === 12))) {
    if (digits.startsWith("84")) digits = "0" + digits.slice(2);
    else if (digits.length < 8 || digits.length > 15) return { error: "Số nước ngoài cần mã quốc gia và 8–15 chữ số." };
    else return { value: "+" + digits };
  }
  if (!digits.startsWith("0") || (digits.length !== 10 && digits.length !== 11)) {
    return { error: "Số Việt Nam gồm 10–11 chữ số, bắt đầu bằng 0 (hoặc +84)." };
  }
  return { value: digits };
}

/** Hiển thị số đã lưu cho dễ đọc: 0912345678 → 0912 345 678. */
export function formatPhone(v: string | null | undefined): string {
  if (!v) return "";
  if (/^0\d{9}$/.test(v)) return `${v.slice(0, 4)} ${v.slice(4, 7)} ${v.slice(7)}`;
  if (/^0\d{10}$/.test(v)) return `${v.slice(0, 3)} ${v.slice(3, 7)} ${v.slice(7)}`;
  return v;
}

export type PlaceParts = { province: string; detail: string };

/** "Xã An Lạc, TP Hải Phòng" → { province: "TP Hải Phòng", detail: "Xã An Lạc" }. Tỉnh lạ / tên cũ → province "". */
export function parsePlace(v: string | null | undefined): PlaceParts {
  const s = clean(v ?? "");
  if (!s) return { province: "", detail: "" };
  const parts = s.split(",").map((x) => x.trim());
  const last = parts[parts.length - 1];
  if ((PROVINCES as readonly string[]).includes(last) || last === ABROAD) {
    return { province: last, detail: parts.slice(0, -1).join(", ") };
  }
  return { province: "", detail: s };
}

export function composePlace({ province, detail }: PlaceParts): string {
  return [clean(detail), province].filter(Boolean).join(", ");
}

/** Số ngày tối đa của tháng: âm lịch 30; dương lịch theo năm (chưa rõ năm thì coi như năm nhuận). */
export function maxDay(month: number | null, year: number | null, lunar: boolean): number {
  if (!month) return 31;
  if (lunar) return 30;
  return new Date(year || 2000, month, 0).getDate();
}

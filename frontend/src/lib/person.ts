import type { components } from "@/lib/api/schema";

export type PersonSummary = components["schemas"]["PersonSummary"];
export type PersonOut = components["schemas"]["PersonOut"];
export type Gender = components["schemas"]["Gender"];
export type EducationLevel = components["schemas"]["EducationLevel"];

export const GENDER_LABELS: Record<Gender, string> = { male: "Nam", female: "Nữ", unknown: "Không rõ" };

export const EDUCATION_LABELS: Record<EducationLevel, string> = {
  primary: "Tiểu học",
  lower_secondary: "THCS",
  upper_secondary: "THPT",
  vocational: "Trung cấp",
  college: "Cao đẳng",
  bachelor: "Đại học",
  master: "Thạc sĩ",
  doctorate: "Tiến sĩ",
  other: "Khác",
};

export const FIELD_LABELS: Record<string, string> = {
  full_name: "Họ tên",
  nickname: "Tên thường gọi",
  taboo_name: "Tên húy",
  alt_names: "Tên khác",
  gender: "Giới tính",
  birth_order: "Con thứ",
  birth_y: "Năm sinh",
  birth_m: "Tháng sinh",
  birth_d: "Ngày sinh",
  birth_lunar: "Ngày sinh âm lịch",
  birth_approx: "Năm sinh ước chừng",
  is_living: "Còn sống",
  death_y: "Năm mất",
  death_m: "Tháng mất",
  death_d: "Ngày mất",
  death_lunar: "Ngày mất âm lịch",
  death_approx: "Năm mất ước chừng",
  memorial_lunar_m: "Tháng giỗ (âm)",
  memorial_lunar_d: "Ngày giỗ (âm)",
  birth_place: "Nơi sinh",
  hometown: "Quê quán",
  residence: "Nơi ở",
  burial_place: "Nơi an táng",
  occupation: "Nghề nghiệp",
  phone: "Điện thoại",
  email: "Email",
  address: "Địa chỉ",
  bio_md: "Tiểu sử",
  avatar_media_id: "Ảnh đại diện",
  education: "Học vấn",
  descriptions: "Các dòng mô tả",
};

export const KIND_LABELS: Record<string, string> = {
  person_create: "Thêm người",
  person_update: "Sửa thông tin",
  person_delete: "Xoá người",
  relation_create: "Thêm quan hệ",
  relation_delete: "Xoá quan hệ",
  media_upload: "Tải ảnh",
  person_merge: "Gộp hồ sơ",
  post_create: "Đăng bản tin",
  account_link: "Nhận hồ sơ",
};

export const STATUS_LABELS: Record<string, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Bị từ chối",
  withdrawn: "Đã rút",
  superseded: "Đã thay thế",
};

export function lifespan(
  p: Pick<PersonSummary, "birth_y" | "death_y" | "is_living"> & { birth_m?: number | null; birth_d?: number | null },
): string {
  const full = p.birth_y && p.birth_m && p.birth_d ? `${p.birth_d}/${p.birth_m}/${p.birth_y}` : null;
  const b = full ?? p.birth_y ?? "?";
  if (!p.birth_y && !p.death_y) return p.is_living === false ? "Đã mất" : "";
  if (p.is_living && !p.death_y) return p.birth_y ? `Sinh ${b}` : "";
  return `${b} – ${p.death_y ?? "?"}`;
}

/** Dòng phụ giúp phân biệt người trùng tên: đời · năm sinh · cha mẹ (hoặc vợ/chồng). */
export function personHint(p: PersonSummary): string {
  return [p.generation ? `Đời ${p.generation}` : null, lifespan(p) || null, p.context ?? null].filter(Boolean).join(" · ");
}

export function partialDate(d?: number | null, m?: number | null, y?: number | null, lunar?: boolean, approx?: boolean) {
  if (!y && !m) return null;
  const parts = [d && m ? `${d}/${m}` : m ? `tháng ${m}` : null, y ? (approx ? `khoảng ${y}` : String(y)) : null]
    .filter(Boolean)
    .join(d && m ? "/" : " ");
  return `${parts}${lunar ? " (âm lịch)" : ""}`;
}

export function displayValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (field === "gender") return GENDER_LABELS[value as Gender] ?? String(value);
  if (field === "education" && Array.isArray(value)) {
    return value.length
      ? value
          .map((e: { level: EducationLevel; school?: string | null }) => `${EDUCATION_LABELS[e.level]}${e.school ? ` – ${e.school}` : ""}`)
          .join("; ")
      : "—";
  }
  if (field === "descriptions" && Array.isArray(value)) {
    return value.length
      ? value.map((d: { label?: string | null; content: string }) => (d.label ? `${d.label}: ${d.content}` : d.content)).join("; ")
      : "—";
  }
  if (Array.isArray(value)) return value.join(", ") || "—";
  return String(value);
}

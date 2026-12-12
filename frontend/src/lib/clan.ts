/** Tên hiển thị của dòng họ khi admin chưa nhập. */
export function clanDisplayName(name: string | null | undefined): string {
  return name?.trim() || "Gia phả dòng họ";
}

/** Lấy thông báo lỗi tiếng Việt từ phản hồi lỗi của FastAPI. */
export function errorMessage(error: unknown, fallback = "Đã có lỗi xảy ra. Vui lòng thử lại."): string {
  if (error && typeof error === "object" && "detail" in error) {
    const detail = (error as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { loc?: unknown[]; msg?: string; type?: string };
      // Lỗi do backend tự kiểm tra (chuẩn hoá tên, số điện thoại, ngày tháng…) đã có câu tiếng Việt.
      if (first.type === "value_error" && first.msg && /[À-ỹđĐ]/.test(first.msg)) return first.msg.replace(/^Value error, /, "");
      const field = first.loc?.[first.loc.length - 1];
      return FIELD_MESSAGES[String(field)] ?? first.msg ?? fallback;
    }
  }
  return fallback;
}

const FIELD_MESSAGES: Record<string, string> = {
  email: "Email không hợp lệ.",
  full_name: "Họ tên phải có ít nhất 2 ký tự.",
  password: "Mật khẩu không hợp lệ.",
  new_password: "Mật khẩu mới không hợp lệ.",
  claim_note: "Vui lòng ghi rõ hơn (ít nhất 3 ký tự).",
  token: "Link không hợp lệ hoặc đã hết hạn.",
};

/** Chỉ cho phép chuyển hướng nội bộ (chống open redirect qua ?next=). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

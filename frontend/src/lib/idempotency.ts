"use client";

import { useRef } from "react";

export const IDEMPOTENCY_HEADER = "Idempotency-Key";

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/**
 * Một khoá cho mỗi lần điền form: bấm gửi lại (mạng chập chờn, bấm 2 lần) dùng lại khoá cũ
 * → máy chủ trả lại kết quả lần trước thay vì tạo bản trùng. Gửi thành công thì đổi khoá mới.
 */
export function useIdempotencyKey() {
  const ref = useRef<string | null>(null);
  return {
    get: () => (ref.current ??= newIdempotencyKey()),
    reset: () => {
      ref.current = null;
    },
  };
}

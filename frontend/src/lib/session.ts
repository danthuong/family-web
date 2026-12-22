import "server-only";

import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { serverApi } from "@/lib/api/server";
import type { components } from "@/lib/api/schema";

export type Me = components["schemas"]["MeOut"];

/** Người dùng hiện tại (gọi backend một lần cho mỗi request), hoặc null nếu chưa đăng nhập. */
export const getMe = cache(async (): Promise<Me | null> => {
  const api = await serverApi();
  const { data, response } = await api.GET("/api/auth/me");
  if (response.status === 401) return null;
  if (!data) throw new Error(`Không lấy được thông tin tài khoản (${response.status})`);
  return data;
});

/** Thông tin dòng họ: layout và trang cùng cần → cũng chỉ gọi backend một lần cho mỗi request. */
export const getClan = cache(async () => {
  const api = await serverApi();
  return api.GET("/api/clan");
});

/** Dùng trong layout của khu vực thành viên: chưa đăng nhập → /login, chưa được duyệt → /pending. */
export async function requireMember(): Promise<Me> {
  const me = await getMe();
  if (!me) redirect("/login");
  if (!me.is_member) redirect("/pending");
  return me;
}

/** Chỉ admin. Người khác nhận 404 (không để lộ là có trang quản trị). */
export async function requireAdmin(): Promise<Me> {
  const me = await requireMember();
  if (me.role !== "admin") notFound();
  return me;
}

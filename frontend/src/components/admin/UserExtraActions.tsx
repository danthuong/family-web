"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PersonPicker } from "@/components/people/PersonPicker";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { components } from "@/lib/api/schema";
import type { PersonSummary } from "@/lib/person";

type AdminUser = components["schemas"]["AdminUserOut"];
type Panel = null | "link" | "role" | "reset2fa";

/** Gắn hồ sơ, cấp/thu quyền admin, đặt lại 2FA, gửi lại lời mời. */
export function UserExtraActions({ user, isSelf }: { user: AdminUser; isSelf: boolean }) {
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [person, setPerson] = useState<PersonSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function call(fn: () => Promise<{ data?: unknown; error?: unknown }>, success: string) {
    setPending(true);
    setError(null);
    const { data, error } = await fn();
    setPending(false);
    if (!data) {
      setError(errorMessage(error));
      return;
    }
    setOk(success);
    setPanel(null);
    router.refresh();
  }

  const path = { params: { path: { user_id: user.id } } };

  function onPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password"));
    if (panel === "role") {
      const role = user.role === "admin" ? "member" : "admin";
      void call(
        () => api.POST("/api/admin/users/{user_id}/role", { ...path, body: { role, password } }),
        role === "admin" ? "Đã cấp quyền quản trị. Người này cần bật 2FA khi vào trang quản trị." : "Đã thu quyền quản trị.",
      );
    } else {
      void call(() => api.POST("/api/admin/users/{user_id}/reset-2fa", { ...path, body: { password } }), "Đã đặt lại 2FA.");
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>
          Hồ sơ trong cây:{" "}
          {user.person_id ? (
            <Link href={`/people/${user.person_id}`} className="font-medium text-son hover:underline">
              {user.person_name ?? "xem"}
            </Link>
          ) : (
            <span className="text-ink-soft">chưa gắn</span>
          )}
        </span>
        <span className="text-ink-soft">2FA: {user.totp_enabled ? "đã bật" : "chưa bật"}</span>
        {user.last_login_at && <span className="text-ink-soft">Đăng nhập gần nhất: {new Date(user.last_login_at).toLocaleString("vi-VN")}</span>}
      </div>
      {ok && <Alert kind="success">{ok}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      <div className="flex flex-wrap gap-2 text-sm">
        <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper-dark" onClick={() => setPanel(panel === "link" ? null : "link")}>
          {user.person_id ? "Đổi hồ sơ" : "Gắn với hồ sơ"}
        </button>
        {user.person_id && (
          <button
            type="button"
            disabled={pending}
            className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper-dark"
            onClick={() => call(() => api.POST("/api/admin/users/{user_id}/link-person", { ...path, body: { person_id: null } }), "Đã gỡ liên kết.")}
          >
            Gỡ hồ sơ
          </button>
        )}
        {user.invited && (
          <button
            type="button"
            disabled={pending}
            className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper-dark"
            onClick={() => call(() => api.POST("/api/admin/users/{user_id}/resend-invite", path), "Đã gửi lại lời mời.")}
          >
            Gửi lại lời mời
          </button>
        )}
        {!isSelf && user.email_verified && (
          <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper-dark" onClick={() => setPanel(panel === "role" ? null : "role")}>
            {user.role === "admin" ? "Thu quyền quản trị" : "Cấp quyền quản trị"}
          </button>
        )}
        {!isSelf && user.totp_enabled && (
          <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper-dark" onClick={() => setPanel(panel === "reset2fa" ? null : "reset2fa")}>
            Đặt lại 2FA (mất điện thoại)
          </button>
        )}
      </div>

      {panel === "link" && (
        <div className="flex flex-col gap-3 rounded-lg bg-paper p-3">
          <PersonPicker label="Chọn người trong cây" value={person} onChange={setPerson} />
          <Button
            type="button"
            className="self-start"
            disabled={!person || pending}
            onClick={() => person && call(() => api.POST("/api/admin/users/{user_id}/link-person", { ...path, body: { person_id: person.id } }), `Đã gắn với ${person.full_name}.`)}
          >
            Gắn
          </Button>
        </div>
      )}

      {(panel === "role" || panel === "reset2fa") && (
        <form onSubmit={onPassword} className="flex flex-col gap-3 rounded-lg bg-paper p-3">
          <p className="text-sm">
            {panel === "role"
              ? user.role === "admin"
                ? `Thu quyền quản trị của ${user.full_name}? Họ sẽ bị đăng xuất.`
                : `Cấp quyền quản trị cho ${user.full_name}? Họ sẽ duyệt được tài khoản và mọi thay đổi gia phả.`
              : `Tắt 2FA của ${user.full_name} để họ thiết lập lại trên điện thoại mới. Chỉ làm khi đã xác minh đúng người (gọi điện).`}{" "}
            Các admin khác sẽ được thông báo.
          </p>
          <Field label="Mật khẩu của bạn (để xác nhận)" name="password" type="password" autoComplete="current-password" required />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>Xác nhận</Button>
            <Button type="button" variant="ghost" onClick={() => setPanel(null)}>Huỷ</Button>
          </div>
        </form>
      )}
    </div>
  );
}

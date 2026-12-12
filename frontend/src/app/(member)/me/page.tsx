import type { Metadata } from "next";

import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { Card } from "@/components/ui/Card";
import { requireMember } from "@/lib/session";

export const metadata: Metadata = { title: "Tài khoản" };

export default async function AccountPage() {
  const me = await requireMember();

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <Card title="Tài khoản của tôi">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3">
          <dt className="text-ink-soft">Họ tên</dt>
          <dd className="font-medium">{me.full_name}</dd>
          <dt className="text-ink-soft">Email</dt>
          <dd className="font-medium break-all">{me.email}</dd>
          <dt className="text-ink-soft">Vai trò</dt>
          <dd className="font-medium">{me.role === "admin" ? "Quản trị viên" : "Thành viên"}</dd>
        </dl>
      </Card>
      <Card title="Đổi mật khẩu">
        <ChangePasswordForm />
      </Card>
    </div>
  );
}

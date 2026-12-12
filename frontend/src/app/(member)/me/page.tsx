import type { Metadata } from "next";
import Link from "next/link";

import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { TwoFactor } from "@/components/auth/TwoFactor";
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
          <dt className="text-ink-soft">Hồ sơ trong cây</dt>
          <dd className="font-medium">
            {me.person_id ? (
              <Link href={`/people/${me.person_id}`} className="text-son hover:underline">
                Xem hồ sơ của tôi
              </Link>
            ) : (
              <span className="text-ink-soft">Chưa gắn — nhờ ban quản trị gắn tài khoản với tên bạn trong cây</span>
            )}
          </dd>
        </dl>
      </Card>
      <div id="2fa">
        <Card title="Xác thực 2 lớp">
          <TwoFactor enabled={me.totp_enabled} isAdmin={me.role === "admin"} />
        </Card>
      </div>
      <Card title="Đổi mật khẩu">
        <ChangePasswordForm />
      </Card>
    </div>
  );
}

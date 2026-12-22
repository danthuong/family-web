import type { Metadata } from "next";
import Link from "next/link";

import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { TwoFactor } from "@/components/auth/TwoFactor";
import { PushSettings } from "@/components/notifications/PushSettings";
import { WhoAmI } from "@/components/people/WhoAmI";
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
              <a href="#who" className="text-son hover:underline">
                Chưa gắn — tìm tên bạn trong cây
              </a>
            )}
          </dd>
        </dl>
      </Card>
      {!me.person_id && (
        <div id="who">
          <Card title="Bạn là ai trong cây?">
            <WhoAmI isAdmin={me.role === "admin"} />
          </Card>
        </div>
      )}
      <div id="thong-bao">
        <Card title="Thông báo trên thiết bị">
          <PushSettings />
        </Card>
      </div>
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

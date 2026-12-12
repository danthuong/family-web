import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LogoutButton } from "@/components/auth/LogoutButton";
import { ClaimForm, ResendVerification } from "@/components/auth/PendingActions";
import { Alert } from "@/components/ui/Alert";
import { Card } from "@/components/ui/Card";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Chờ duyệt" };

export default async function PendingPage() {
  const me = await getMe();
  if (!me) redirect("/login");
  if (me.is_member) redirect("/");

  const blocked = me.status === "suspended" || me.status === "rejected";

  return (
    <Card title={`Xin chào, ${me.full_name}`}>
      <div className="flex flex-col gap-6">
        {blocked ? (
          <Alert kind="error">Tài khoản đã bị vô hiệu hoá. Vui lòng liên hệ ban quản trị dòng họ.</Alert>
        ) : !me.email_verified ? (
          <>
            <Alert kind="info">
              Bước 1/2: Hãy mở email <strong>{me.email}</strong> và bấm vào link xác thực. Nhớ kiểm tra cả hộp
              thư rác.
            </Alert>
            <ResendVerification />
          </>
        ) : (
          <>
            <Alert kind="info">
              Bước 2/2: Email đã được xác thực. Tài khoản đang chờ ban quản trị dòng họ duyệt. Bạn sẽ nhận
              được email khi được duyệt.
            </Alert>
            <ClaimForm initial={me.claim_note} />
          </>
        )}
        <div className="border-t border-line pt-4 text-center">
          <LogoutButton />
        </div>
      </div>
    </Card>
  );
}

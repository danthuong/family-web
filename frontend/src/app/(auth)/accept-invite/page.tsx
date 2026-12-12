"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

function AcceptInvite() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirm")) {
      setError("Mật khẩu nhập lại không khớp.");
      return;
    }
    setPending(true);
    setError(null);
    const { data, error } = await api.POST("/api/auth/accept-invite", {
      body: { token, password: String(form.get("password")) },
    });
    setPending(false);
    if (!data) {
      setError(errorMessage(error));
      return;
    }
    router.replace("/");
    router.refresh();
  }

  if (!token) {
    return (
      <Card title="Lời mời">
        <Alert kind="error">Link không hợp lệ hoặc đã hết hạn.</Alert>
      </Card>
    );
  }
  return (
    <Card title="Chào mừng bạn đến với gia phả dòng họ">
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <p className="text-ink-soft">Đặt mật khẩu để hoàn tất. Lần sau bạn đăng nhập bằng email nhận thư mời và mật khẩu này.</p>
        {error && <Alert kind="error">{error}</Alert>}
        <Field label="Mật khẩu" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} hint="Ít nhất 10 ký tự, không nên trùng tên hay email." />
        <Field label="Nhập lại mật khẩu" name="confirm" type="password" autoComplete="new-password" required />
        <Button type="submit" disabled={pending}>
          {pending ? "Đang lưu…" : "Đặt mật khẩu và vào trang gia phả"}
        </Button>
      </form>
    </Card>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense>
      <AcceptInvite />
    </Suspense>
  );
}

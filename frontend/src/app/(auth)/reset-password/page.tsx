"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

function ResetPassword() {
  const token = useSearchParams().get("token") ?? "";
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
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
    const { data, error } = await api.POST("/api/auth/reset-password", {
      body: { token, password: String(form.get("password")) },
    });
    setPending(false);
    if (data) setDone(data.message);
    else setError(errorMessage(error));
  }

  if (!token) {
    return (
      <Card title="Đặt lại mật khẩu">
        <Alert kind="error">Link không hợp lệ hoặc đã hết hạn.</Alert>
      </Card>
    );
  }

  return (
    <Card title="Đặt mật khẩu mới">
      {done ? (
        <>
          <Alert kind="success">{done}</Alert>
          <Link href="/login" className="mt-6 inline-block font-medium text-son hover:underline">
            Đăng nhập →
          </Link>
        </>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          {error && <Alert kind="error">{error}</Alert>}
          <Field
            label="Mật khẩu mới"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={128}
            hint="Ít nhất 10 ký tự."
          />
          <Field label="Nhập lại mật khẩu mới" name="confirm" type="password" autoComplete="new-password" required />
          <Button type="submit" disabled={pending}>
            {pending ? "Đang lưu…" : "Đặt mật khẩu mới"}
          </Button>
        </form>
      )}
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}

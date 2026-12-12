"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { useTurnstile } from "@/components/auth/Turnstile";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export default function RegisterPage() {
  const ts = useTurnstile();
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
    const { data, error } = await api.POST("/api/auth/register", {
      headers: ts.headers,
      body: {
        full_name: String(form.get("full_name")),
        email: String(form.get("email")),
        password: String(form.get("password")),
      },
    });
    setPending(false);
    ts.reset();
    if (data) setDone(data.message);
    else setError(errorMessage(error));
  }

  if (done) {
    return (
      <Card title="Kiểm tra email của bạn">
        <Alert kind="success">{done}</Alert>
        <p className="mt-4 text-ink-soft">
          Sau khi xác thực email, ban quản trị dòng họ sẽ xem xét và duyệt tài khoản của bạn.
        </p>
        <Link href="/login" className="mt-6 inline-block font-medium text-son hover:underline">
          ← Về trang đăng nhập
        </Link>
      </Card>
    );
  }

  return (
    <Card title="Đăng ký tài khoản">
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        {error && <Alert kind="error">{error}</Alert>}
        <Field label="Họ và tên" name="full_name" autoComplete="name" required minLength={2} maxLength={200} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Mật khẩu"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint="Ít nhất 10 ký tự. Nên dùng một cụm từ dễ nhớ, ví dụ: cay-da-dau-lang-2025"
        />
        <Field label="Nhập lại mật khẩu" name="confirm" type="password" autoComplete="new-password" required />
        {ts.widget}
        <Button type="submit" disabled={pending || !ts.ready}>
          {pending ? "Đang gửi…" : "Đăng ký"}
        </Button>
      </form>
      <p className="mt-6 text-center text-ink-soft">
        Đã có tài khoản?{" "}
        <Link href="/login" className="font-medium text-son hover:underline">
          Đăng nhập
        </Link>
      </p>
    </Card>
  );
}

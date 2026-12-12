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

export default function ForgotPasswordPage() {
  const ts = useTurnstile();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { data, error } = await api.POST("/api/auth/forgot-password", {
      headers: ts.headers,
      body: { email: String(form.get("email")) },
    });
    setPending(false);
    ts.reset();
    if (data) setDone(data.message);
    else setError(errorMessage(error));
  }

  return (
    <Card title="Quên mật khẩu">
      {done ? (
        <Alert kind="success">{done}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          {error && <Alert kind="error">{error}</Alert>}
          <p className="text-ink-soft">Nhập email đã đăng ký, chúng tôi sẽ gửi link đặt lại mật khẩu.</p>
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          {ts.widget}
        <Button type="submit" disabled={pending || !ts.ready}>
            {pending ? "Đang gửi…" : "Gửi link đặt lại"}
          </Button>
        </form>
      )}
      <Link href="/login" className="mt-6 inline-block font-medium text-son hover:underline">
        ← Về trang đăng nhập
      </Link>
    </Card>
  );
}

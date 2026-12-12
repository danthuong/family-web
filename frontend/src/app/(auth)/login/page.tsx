"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage, safeNext } from "@/lib/api/errors";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { data, error } = await api.POST("/api/auth/login", {
      body: { email: String(form.get("email")), password: String(form.get("password")) },
    });
    setPending(false);
    if (!data) {
      setError(errorMessage(error));
      return;
    }
    router.replace(data.is_member ? safeNext(params.get("next")) : "/pending");
    router.refresh();
  }

  return (
    <Card title="Đăng nhập">
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        {error && <Alert kind="error">{error}</Alert>}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Mật khẩu" name="password" type="password" autoComplete="current-password" required />
        <Button type="submit" disabled={pending}>
          {pending ? "Đang đăng nhập…" : "Đăng nhập"}
        </Button>
      </form>
      <div className="mt-6 flex flex-col gap-2 text-center">
        <Link href="/forgot-password" className="text-son hover:underline">
          Quên mật khẩu?
        </Link>
        <p className="text-ink-soft">
          Chưa có tài khoản?{" "}
          <Link href="/register" className="font-medium text-son hover:underline">
            Đăng ký
          </Link>
        </p>
      </div>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

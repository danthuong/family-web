"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { useTurnstile } from "@/components/auth/Turnstile";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage, safeNext } from "@/lib/api/errors";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const ts = useTurnstile();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [useRecovery, setUseRecovery] = useState(false);

  function done(me: { is_member: boolean }) {
    router.replace(me.is_member ? safeNext(params.get("next")) : "/pending");
    router.refresh();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { data, error } = await api.POST("/api/auth/login", {
      headers: ts.headers,
      body: { email: String(form.get("email")), password: String(form.get("password")) },
    });
    setPending(false);
    ts.reset();
    if (!data) {
      setError(errorMessage(error));
      return;
    }
    if ("mfa_required" in data && data.mfa_required) {
      setMfaToken(data.mfa_token);
      return;
    }
    done(data as { is_member: boolean });
  }

  async function onCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mfaToken) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { data, error } = await api.POST("/api/auth/login/mfa", {
      body: { mfa_token: mfaToken, code: String(form.get("code")).trim() },
    });
    setPending(false);
    if (!data) {
      const msg = errorMessage(error);
      setError(msg);
      if (msg.includes("hết hạn")) setMfaToken(null);
      return;
    }
    done(data);
  }

  if (mfaToken) {
    return (
      <Card title="Xác thực 2 lớp">
        <form onSubmit={onCode} className="flex flex-col gap-5">
          {error && <Alert kind="error">{error}</Alert>}
          <p className="text-ink-soft">
            {useRecovery
              ? "Nhập một trong các mã khôi phục bạn đã lưu (dạng xxxxx-xxxxx). Mỗi mã chỉ dùng được một lần."
              : "Mở ứng dụng xác thực (Google Authenticator, Microsoft Authenticator…) trên điện thoại và nhập mã 6 số."}
          </p>
          <Field
            key={useRecovery ? "recovery" : "totp"}
            label={useRecovery ? "Mã khôi phục" : "Mã 6 số"}
            name="code"
            autoComplete="one-time-code"
            inputMode={useRecovery ? "text" : "numeric"}
            pattern={useRecovery ? undefined : "[0-9 ]{6,7}"}
            maxLength={useRecovery ? 20 : 7}
            autoFocus
            required
            className="text-center text-2xl tracking-[0.4em]"
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Đang kiểm tra…" : "Xác nhận"}
          </Button>
        </form>
        <div className="mt-6 flex flex-col gap-2 text-center text-sm">
          <button type="button" className="text-son hover:underline" onClick={() => setUseRecovery(!useRecovery)}>
            {useRecovery ? "Dùng mã 6 số trên điện thoại" : "Mất điện thoại? Dùng mã khôi phục"}
          </button>
          <button type="button" className="text-ink-soft hover:underline" onClick={() => setMfaToken(null)}>
            ← Quay lại
          </button>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Đăng nhập">
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        {error && <Alert kind="error">{error}</Alert>}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Mật khẩu" name="password" type="password" autoComplete="current-password" required />
        {ts.widget}
        <Button type="submit" disabled={pending || !ts.ready}>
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

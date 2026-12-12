"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

/**
 * Không tự xác thực khi mở trang: một số trình quét email tự mở link trong thư,
 * nên người dùng phải bấm nút.
 */
function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function verify() {
    setPending(true);
    const { data, error } = await api.POST("/api/auth/verify-email", { body: { token } });
    setPending(false);
    setResult(data ? { ok: true, message: data.message } : { ok: false, message: errorMessage(error) });
  }

  return (
    <Card title="Xác thực email">
      {result ? (
        <Alert kind={result.ok ? "success" : "error"}>{result.message}</Alert>
      ) : token ? (
        <div className="flex flex-col gap-4">
          <p>Bấm nút dưới đây để hoàn tất xác thực email.</p>
          <Button onClick={verify} disabled={pending}>
            {pending ? "Đang xác thực…" : "Xác thực email"}
          </Button>
        </div>
      ) : (
        <Alert kind="error">Link không hợp lệ hoặc đã hết hạn.</Alert>
      )}
      <Link href="/login" className="mt-6 inline-block font-medium text-son hover:underline">
        Đến trang đăng nhập →
      </Link>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}

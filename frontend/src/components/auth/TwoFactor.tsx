"use client";

import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

type Step = "idle" | "password" | "scan" | "codes" | "manage-regen" | "manage-disable";

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <Alert kind="info">
        <strong>Lưu các mã khôi phục này ở nơi an toàn</strong> (in ra giấy, hoặc chép vào sổ). Khi mất điện thoại, mỗi mã
        dùng được một lần để đăng nhập. Mã chỉ hiện một lần duy nhất.
      </Alert>
      <ul className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-paper p-4 font-mono text-lg">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>
          Sao chép
        </Button>
        <Button type="button" variant="secondary" onClick={() => window.print()}>
          In ra giấy
        </Button>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-5 accent-son" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        Tôi đã lưu các mã này
      </label>
      <Button type="button" disabled={!saved} onClick={onDone}>
        Xong
      </Button>
    </div>
  );
}

export function TwoFactor({ enabled, isAdmin }: { enabled: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  async function run<T>(fn: () => Promise<{ data?: T; error?: unknown }>): Promise<T | null> {
    setPending(true);
    setError(null);
    const { data, error } = await fn();
    setPending(false);
    if (!data) {
      setError(errorMessage(error));
      return null;
    }
    return data;
  }

  async function onPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password"));
    const data = await run(() => api.POST("/api/auth/totp/setup", { body: { password } }));
    if (!data) return;
    const qr = await QRCode.toDataURL(data.otpauth_uri, { margin: 1, width: 240 });
    setSetup({ secret: data.secret, qr });
    setStep("scan");
  }

  async function onEnable(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code")).replace(/\s/g, "");
    const data = await run(() => api.POST("/api/auth/totp/enable", { body: { code } }));
    if (!data) return;
    setCodes(data.recovery_codes);
    setStep("codes");
  }

  async function onManage(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = { password: String(form.get("password")), code: String(form.get("code")).trim() };
    if (step === "manage-regen") {
      const data = await run(() => api.POST("/api/auth/totp/recovery-codes", { body }));
      if (data) {
        setCodes(data.recovery_codes);
        setStep("codes");
      }
    } else {
      const data = await run(() => api.POST("/api/auth/totp/disable", { body }));
      if (data) {
        setMessage(data.message);
        setStep("idle");
        router.refresh();
      }
    }
  }

  const finish = () => {
    setStep("idle");
    setSetup(null);
    setCodes([]);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      {message && <Alert kind="success">{message}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {step === "codes" && <RecoveryCodes codes={codes} onDone={finish} />}

      {step === "idle" && !enabled && (
        <>
          <p className="text-ink-soft">
            Khi bật, mỗi lần đăng nhập bạn nhập thêm mã 6 số từ ứng dụng trên điện thoại. Kẻ gian biết mật khẩu cũng không vào
            được.
            {isAdmin && <strong className="text-son"> Quản trị viên bắt buộc phải bật để dùng trang quản trị.</strong>}
          </p>
          <Button type="button" className="self-start" onClick={() => setStep("password")}>
            Bật xác thực 2 lớp
          </Button>
        </>
      )}

      {step === "password" && (
        <form onSubmit={onPassword} className="flex flex-col gap-4">
          <Field label="Nhập mật khẩu để tiếp tục" name="password" type="password" autoComplete="current-password" required />
          <div className="flex gap-3">
            <Button type="submit" disabled={pending}>Tiếp tục</Button>
            <Button type="button" variant="ghost" onClick={() => setStep("idle")}>Huỷ</Button>
          </div>
        </form>
      )}

      {step === "scan" && setup && (
        <form onSubmit={onEnable} className="flex flex-col gap-4">
          <ol className="list-decimal space-y-1 pl-5 text-ink-soft">
            <li>Cài ứng dụng <strong>Google Authenticator</strong> hoặc <strong>Microsoft Authenticator</strong> trên điện thoại.</li>
            <li>Trong ứng dụng, chọn “Thêm” → “Quét mã QR” và quét mã dưới đây.</li>
            <li>Nhập mã 6 số ứng dụng hiện ra.</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh QR tạo tại chỗ (data URL) */}
          <img src={setup.qr} alt="Mã QR để thêm vào ứng dụng xác thực" width={240} height={240} className="self-center rounded-lg border border-line" />
          <details className="text-sm text-ink-soft">
            <summary className="cursor-pointer">Không quét được? Nhập mã thủ công</summary>
            <p className="mt-2 font-mono text-base break-all text-ink">{setup.secret.match(/.{1,4}/g)?.join(" ")}</p>
          </details>
          <Field label="Mã 6 số" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="text-center text-2xl tracking-[0.4em]" />
          <div className="flex gap-3">
            <Button type="submit" disabled={pending}>Xác nhận và bật</Button>
            <Button type="button" variant="ghost" onClick={() => setStep("idle")}>Huỷ</Button>
          </div>
        </form>
      )}

      {step === "idle" && enabled && (
        <>
          <Alert kind="success">Xác thực 2 lớp đang bật.</Alert>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" onClick={() => setStep("manage-regen")}>
              Tạo mã khôi phục mới
            </Button>
            {!isAdmin && (
              <Button type="button" variant="ghost" onClick={() => setStep("manage-disable")}>
                Tắt xác thực 2 lớp
              </Button>
            )}
          </div>
        </>
      )}

      {(step === "manage-regen" || step === "manage-disable") && (
        <form onSubmit={onManage} className="flex flex-col gap-4">
          <p className="text-ink-soft">
            {step === "manage-regen" ? "Các mã khôi phục cũ sẽ hết hiệu lực." : "Tài khoản sẽ chỉ còn được bảo vệ bằng mật khẩu."}
          </p>
          <Field label="Mật khẩu" name="password" type="password" autoComplete="current-password" required />
          <Field label="Mã 6 số hiện tại" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} required />
          <div className="flex gap-3">
            <Button type="submit" disabled={pending}>Xác nhận</Button>
            <Button type="button" variant="ghost" onClick={() => setStep("idle")}>Huỷ</Button>
          </div>
        </form>
      )}
    </div>
  );
}

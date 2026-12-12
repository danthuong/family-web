"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function ResendVerification() {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function resend() {
    setPending(true);
    const { data, error } = await api.POST("/api/auth/resend-verification");
    setPending(false);
    setMessage(data ? { ok: true, text: data.message } : { ok: false, text: errorMessage(error) });
  }

  return (
    <div className="flex flex-col gap-3">
      {message && <Alert kind={message.ok ? "success" : "error"}>{message.text}</Alert>}
      <Button variant="secondary" onClick={resend} disabled={pending}>
        Gửi lại email xác thực
      </Button>
    </div>
  );
}

export function ClaimForm({ initial }: { initial: string | null }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    const { data, error } = await api.POST("/api/auth/claim", {
      body: { claim_note: String(form.get("claim_note")) },
    });
    setPending(false);
    setMessage(data ? { ok: true, text: "Đã lưu. Ban quản trị sẽ dùng thông tin này để xác minh." } : { ok: false, text: errorMessage(error) });
    if (data) router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {message && <Alert kind={message.ok ? "success" : "error"}>{message.text}</Alert>}
      <TextArea
        label="Bạn là ai trong dòng họ?"
        name="claim_note"
        defaultValue={initial ?? ""}
        required
        minLength={3}
        maxLength={1000}
        placeholder="Ví dụ: Tôi là Nguyễn Văn Bình, con trai ông Nguyễn Văn An (đời 7), chi trưởng, hiện ở Hà Nội."
        hint="Ghi càng rõ càng giúp ban quản trị duyệt nhanh: tên cha mẹ, ông bà, đời thứ, chi/phái."
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Đang lưu…" : "Lưu thông tin"}
      </Button>
    </form>
  );
}

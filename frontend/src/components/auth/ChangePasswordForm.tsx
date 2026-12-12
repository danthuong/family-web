"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function ChangePasswordForm() {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    if (form.get("new_password") !== form.get("confirm")) {
      setMessage({ ok: false, text: "Mật khẩu mới nhập lại không khớp." });
      return;
    }
    setPending(true);
    const { data, error } = await api.POST("/api/auth/change-password", {
      body: {
        current_password: String(form.get("current_password")),
        new_password: String(form.get("new_password")),
      },
    });
    setPending(false);
    if (data) {
      formEl.reset();
      setMessage({ ok: true, text: data.message });
    } else {
      setMessage({ ok: false, text: errorMessage(error) });
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      {message && <Alert kind={message.ok ? "success" : "error"}>{message.text}</Alert>}
      <Field label="Mật khẩu hiện tại" name="current_password" type="password" autoComplete="current-password" required />
      <Field
        label="Mật khẩu mới"
        name="new_password"
        type="password"
        autoComplete="new-password"
        required
        minLength={10}
        maxLength={128}
        hint="Ít nhất 10 ký tự."
      />
      <Field label="Nhập lại mật khẩu mới" name="confirm" type="password" autoComplete="new-password" required />
      <Button type="submit" disabled={pending}>
        {pending ? "Đang lưu…" : "Đổi mật khẩu"}
      </Button>
    </form>
  );
}

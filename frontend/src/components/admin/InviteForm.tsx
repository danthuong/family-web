"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PersonPicker } from "@/components/people/PersonPicker";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { PersonSummary } from "@/lib/person";

export function InviteForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState<PersonSummary | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    setPending(true);
    const { data, error } = await api.POST("/api/admin/users/invite", {
      body: { email: String(form.get("email")), full_name: String(form.get("full_name")), person_id: person?.id ?? null },
    });
    setPending(false);
    if (!data) {
      setMsg({ kind: "error", text: errorMessage(error) });
      return;
    }
    setMsg({ kind: "success", text: `Đã gửi lời mời tới ${data.email}. Link có hiệu lực 7 ngày.` });
    formEl.reset();
    setPerson(null);
    router.refresh();
  }

  if (!open)
    return (
      <Button type="button" variant="secondary" className="self-start" onClick={() => setOpen(true)}>
        + Mời người trong họ qua email
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5">
      <p className="text-ink-soft">Tài khoản được mời đã được duyệt sẵn; người nhận chỉ cần bấm link trong email để đặt mật khẩu.</p>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Họ tên" name="full_name" required minLength={2} maxLength={200} />
        <Field label="Email" name="email" type="email" required maxLength={254} />
      </div>
      <PersonPicker label="Gắn với người trong cây (tuỳ chọn)" value={person} onChange={setPerson} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{pending ? "Đang gửi…" : "Gửi lời mời"}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Đóng</Button>
      </div>
    </form>
  );
}

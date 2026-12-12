"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PersonPicker } from "@/components/people/PersonPicker";
import { useSubmitRequest } from "@/components/requests/useSubmitRequest";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import type { PersonSummary } from "@/lib/person";

function useDone(isAdmin: boolean) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return {
    msg,
    done(status: string, redirectTo?: string) {
      if (status === "approved") {
        if (redirectTo) router.push(redirectTo);
        router.refresh();
        setMsg(isAdmin ? "Đã lưu." : "Đã được duyệt.");
      } else {
        setMsg("Đã gửi đề xuất, chờ ban quản trị duyệt.");
      }
    },
  };
}

/** Xoá một người (kèm lý do). */
export function DeletePerson({ person, isAdmin }: { person: PersonSummary; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const req = useSubmitRequest(isAdmin);
  const { msg, done } = useDone(isAdmin);

  if (msg) return <Alert kind="success">{msg}</Alert>;
  if (!open)
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        {isAdmin ? "Xoá người này" : "Đề xuất xoá"}
      </Button>
    );
  return (
    <div className="flex w-full flex-col gap-3 rounded-xl border border-son/30 bg-son/5 p-4">
      <p className="font-semibold text-son-dark">Xoá {person.full_name} khỏi gia phả?</p>
      <p className="text-sm text-ink-soft">
        Hồ sơ được ẩn đi (vẫn khôi phục được từ nhật ký). Chỉ xoá được khi người này không còn con trong cây.
      </p>
      <TextArea label="Lý do *" value={reason} onChange={(e) => { setReason(e.target.value); req.reset(); }} maxLength={1000} placeholder="Ví dụ: nhập trùng với hồ sơ khác" />
      {req.panel}
      <div className="flex gap-2">
        <Button
          disabled={req.pending || reason.trim().length < 3 || (req.conflict !== null && !req.ready)}
          onClick={async () => {
            const res = await req.submit("person_delete", { person_id: person.id, reason: reason.trim() });
            if (res) done(res.status, "/people");
          }}
        >
          Xác nhận xoá
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Huỷ
        </Button>
      </div>
    </div>
  );
}

type RelPayload =
  | { type: "parent_child"; parent_id: string; child_id: string }
  | { type: "union"; partner_a_id: string; partner_b_id: string };

/** Nút gỡ một quan hệ (cha/mẹ–con hoặc vợ/chồng). */
export function RemoveRelation({ relation, label, isAdmin }: { relation: RelPayload; label: string; isAdmin: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const req = useSubmitRequest(isAdmin);
  const { msg, done } = useDone(isAdmin);
  if (msg) return <span className="text-sm text-emerald-800">{msg}</span>;
  if (!confirm)
    return (
      <button type="button" className="text-sm text-ink-soft hover:text-son hover:underline" onClick={() => setConfirm(true)}>
        Gỡ
      </button>
    );
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg bg-paper p-3 text-sm">
      <p>{label}</p>
      {req.panel}
      <div className="flex gap-3">
        <button
          type="button"
          disabled={req.pending || (req.conflict !== null && !req.ready)}
          className="font-semibold text-son hover:underline disabled:opacity-50"
          onClick={async () => {
            const res = await req.submit("relation_delete", { relation });
            if (res) done(res.status);
          }}
        >
          Xác nhận gỡ
        </button>
        <button type="button" className="hover:underline" onClick={() => { setConfirm(false); req.reset(); }}>
          Huỷ
        </button>
      </div>
    </div>
  );
}

/** Nối người này với một người đã có trong cây. */
export function LinkExisting({ person, isAdmin, excludeIds }: { person: PersonSummary; isAdmin: boolean; excludeIds: string[] }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"child" | "parent" | "spouse">("child");
  const [other, setOther] = useState<PersonSummary | null>(null);
  const req = useSubmitRequest(isAdmin);
  const { msg, done } = useDone(isAdmin);

  if (msg) return <Alert kind="success">{msg}</Alert>;
  if (!open)
    return (
      <button type="button" className="text-sm font-medium text-son hover:underline" onClick={() => setOpen(true)}>
        Nối với người đã có trong cây…
      </button>
    );

  const relation: RelPayload | null = !other
    ? null
    : type === "child"
      ? { type: "parent_child", parent_id: person.id, child_id: other.id }
      : type === "parent"
        ? { type: "parent_child", parent_id: other.id, child_id: person.id }
        : { type: "union", partner_a_id: person.id, partner_b_id: other.id };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-paper p-4">
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Người kia là… của {person.full_name}</span>
        <select value={type} onChange={(e) => { setType(e.target.value as typeof type); req.reset(); }} className="rounded-lg border border-line bg-white px-4 py-3">
          <option value="child">Con</option>
          <option value="parent">Cha/mẹ</option>
          <option value="spouse">Vợ/chồng</option>
        </select>
      </label>
      <PersonPicker label="Chọn người" value={other} onChange={(p) => { setOther(p); req.reset(); }} excludeIds={[person.id, ...excludeIds]} />
      {req.panel}
      <div className="flex gap-2">
        <Button
          disabled={!relation || req.pending || (req.conflict !== null && !req.ready)}
          onClick={async () => {
            if (!relation) return;
            const res = await req.submit("relation_create", { relation });
            if (res) done(res.status);
          }}
        >
          {isAdmin ? "Nối quan hệ" : "Gửi đề xuất"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Huỷ
        </Button>
      </div>
    </div>
  );
}

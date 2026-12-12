"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PersonPicker } from "@/components/people/PersonPicker";
import { IconClose } from "@/components/site/Icons";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, TextArea } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { MediaOut } from "@/lib/media";

type Ref = { id: string; full_name: string };

/** Admin: sửa chú thích / năm / người trong ảnh, hoặc gỡ khỏi thư viện. */
export function MediaAdminActions({ media }: { media: MediaOut }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [caption, setCaption] = useState(media.caption ?? "");
  const [year, setYear] = useState(media.taken_y ? String(media.taken_y) : "");
  const [people, setPeople] = useState<Ref[]>(media.people);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    const { error } = await api.PATCH("/api/admin/media/{media_id}", {
      params: { path: { media_id: media.id } },
      body: { caption: caption.trim() || null, taken_y: year ? Number(year) : null, person_ids: people.map((p) => p.id) },
    });
    setPending(false);
    if (error) return setError(errorMessage(error));
    setOpen(false);
    router.refresh();
  }

  async function remove() {
    if (!window.confirm("Gỡ file này khỏi thư viện? Ảnh sẽ biến mất khỏi hồ sơ và bản tin đang dùng nó.")) return;
    setPending(true);
    const { error } = await api.DELETE("/api/admin/media/{media_id}", { params: { path: { media_id: media.id } } });
    setPending(false);
    if (error) return setError(errorMessage(error));
    router.push("/media");
    router.refresh();
  }

  if (!open) {
    return (
      <div className="flex flex-wrap gap-3">
        {error && <Alert kind="error">{error}</Alert>}
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Sửa thông tin ảnh
        </Button>
        <Button variant="ghost" onClick={remove} disabled={pending}>
          Gỡ khỏi thư viện
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-6">
      {error && <Alert kind="error">{error}</Alert>}
      <TextArea label="Chú thích" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={1000} />
      <Field label="Năm chụp" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} />
      <PersonPicker label="Thêm người trong ảnh" value={null} excludeIds={people.map((p) => p.id)} onChange={(p) => p && setPeople((s) => [...s, p])} />
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-1 rounded-full bg-paper-dark py-1 pr-1 pl-3 text-sm font-medium">
              {p.full_name}
              <button type="button" aria-label={`Bỏ ${p.full_name}`} onClick={() => setPeople((s) => s.filter((x) => x.id !== p.id))} className="flex size-7 items-center justify-center rounded-full hover:bg-line">
                <IconClose size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-3">
        <Button onClick={save} disabled={pending}>
          {pending ? "Đang lưu…" : "Lưu"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Huỷ
        </Button>
      </div>
    </div>
  );
}

/** Đặt ảnh làm ảnh đại diện của một người (đề xuất sửa hồ sơ; admin thì áp dụng ngay). */
export function SetAvatarButton({ mediaId, person, isAdmin }: { mediaId: string; person: Ref; isAdmin: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "pending" | "done" | string>("idle");

  async function go() {
    setState("pending");
    const { data, error } = await api.POST("/api/requests", {
      body: { kind: "person_update", payload: { person_id: person.id, changes: { avatar_media_id: mediaId } }, note: null, acknowledged: [] },
    });
    if (!data) return setState(errorMessage(error));
    setState("done");
    if (data.status === "approved") router.refresh();
  }

  if (state === "done") {
    return <span className="text-sm text-ink-soft">{isAdmin ? `Đã đặt làm ảnh đại diện của ${person.full_name}.` : "Đã gửi đề xuất, chờ duyệt."}</span>;
  }
  return (
    <span className="flex flex-col gap-1">
      <button type="button" onClick={go} disabled={state === "pending"} className="text-left text-sm font-semibold text-son hover:underline disabled:opacity-60">
        Đặt làm ảnh đại diện của {person.full_name}
      </button>
      {state !== "idle" && state !== "pending" && <span className="text-sm text-danger">{state}</span>}
    </span>
  );
}

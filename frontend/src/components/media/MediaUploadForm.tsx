"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MediaUploader, type Attached } from "@/components/media/MediaUploader";
import { PersonPicker } from "@/components/people/PersonPicker";
import { useSubmitRequest } from "@/components/requests/useSubmitRequest";
import { IconClose } from "@/components/site/Icons";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, TextArea } from "@/components/ui/Field";
import type { PersonSummary } from "@/lib/person";

/** Đưa ảnh/tư liệu vào thư viện: member gửi đề xuất, admin đăng ngay. */
export function MediaUploadForm({ isAdmin, person }: { isAdmin: boolean; person: PersonSummary | null }) {
  const router = useRouter();
  const [files, setFiles] = useState<Attached[]>([]);
  const [uploading, setUploading] = useState(0);
  const [people, setPeople] = useState<PersonSummary[]>(person ? [person] : []);
  const [year, setYear] = useState("");
  const [avatarFor, setAvatarFor] = useState<string>("");
  const req = useSubmitRequest(isAdmin);

  const firstIsImage = files[0]?.media.kind === "image";
  const yearNum = year ? Number(year) : null;
  const yearOk = yearNum === null || (Number.isInteger(yearNum) && yearNum >= 1000 && yearNum <= 2200);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const created = await req.submit("media_upload", {
      items: files.map((a) => ({ media_id: a.media.id, caption: a.caption.trim() || null })),
      person_ids: people.map((p) => p.id),
      taken_y: yearNum,
      avatar_for: firstIsImage && avatarFor ? avatarFor : null,
    });
    if (!created) return;
    if (created.status === "approved") {
      router.push(person ? `/people/${person.id}` : "/media");
      router.refresh();
    } else {
      router.push(`/requests/${created.id}`);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      {!isAdmin && (
        <Alert kind="info">Ảnh của bạn sẽ được ban quản trị xem trước khi hiện trong thư viện. Trong lúc chờ, chỉ bạn và ban quản trị xem được.</Alert>
      )}
      <MediaUploader
        label="Ảnh & tài liệu *"
        hint="Ảnh chụp cũ, gia phả viết tay, bằng khen, giấy tờ (PDF)… Ảnh được thu nhỏ và xoá thông tin vị trí chụp trước khi lưu."
        value={files}
        onChange={setFiles}
        allowDocuments
        withCaptions
        onBusyChange={(b) => setUploading((n) => n + (b ? 1 : -1))}
      />

      <div className="flex flex-col gap-3">
        <PersonPicker
          label="Trong ảnh có ai? (không bắt buộc)"
          value={null}
          excludeIds={people.map((p) => p.id)}
          onChange={(p) => p && setPeople((s) => [...s, p])}
        />
        {people.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {people.map((p) => (
              <li key={p.id} className="flex items-center gap-1 rounded-full bg-paper-dark py-1 pr-1 pl-3 text-sm font-medium">
                {p.full_name}
                <button
                  type="button"
                  aria-label={`Bỏ ${p.full_name}`}
                  onClick={() => {
                    setPeople((s) => s.filter((x) => x.id !== p.id));
                    if (avatarFor === p.id) setAvatarFor("");
                  }}
                  className="flex size-7 items-center justify-center rounded-full hover:bg-line"
                >
                  <IconClose size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Field
        label="Năm chụp (nếu biết)"
        inputMode="numeric"
        value={year}
        onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
        placeholder="Ví dụ: 1975"
        hint={yearOk ? undefined : "Năm không hợp lệ."}
      />

      {firstIsImage && people.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="avatar-for" className="font-medium">
            Dùng ảnh đầu tiên làm ảnh đại diện cho
          </label>
          <select
            id="avatar-for"
            value={avatarFor}
            onChange={(e) => setAvatarFor(e.target.value)}
            className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-base focus:border-ink-soft focus:ring-4 focus:ring-bronze/20 focus:outline-none"
          >
            <option value="">Không đặt</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
        </div>
      )}

      {!isAdmin && !req.conflict && (
        <TextArea label="Ghi chú cho ban quản trị (tuỳ chọn)" value={req.note} onChange={(e) => req.setNote(e.target.value)} maxLength={2000} />
      )}
      {req.panel}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={req.pending || uploading > 0 || files.length === 0 || !yearOk || (!!req.conflict && !req.ready)}>
          {uploading > 0 ? "Đang tải ảnh…" : req.pending ? "Đang gửi…" : isAdmin ? "Đưa vào thư viện" : "Gửi đề xuất"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Huỷ
        </Button>
      </div>
    </form>
  );
}

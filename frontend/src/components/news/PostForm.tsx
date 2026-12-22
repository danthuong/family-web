"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import ReactMarkdown from "react-markdown";

import { MediaUploader, type Attached } from "@/components/media/MediaUploader";
import { useSubmitRequest } from "@/components/requests/useSubmitRequest";
import { IDEMPOTENCY_HEADER, useIdempotencyKey } from "@/lib/idempotency";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, TextArea } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { CATEGORIES, type PostCategory, type PostOut } from "@/lib/posts";

type Values = {
  title: string;
  category: PostCategory;
  excerpt: string;
  body_md: string;
  event_date: string;
  event_place: string;
  pinned: boolean;
};

const SELECT =
  "w-full rounded-xl border border-line bg-surface px-4 py-3 text-base text-ink focus:border-ink-soft focus:ring-4 focus:ring-bronze/20 focus:outline-none";

/**
 * Soạn bản tin.
 * - Admin: đăng ngay / lưu nháp / sửa (gọi thẳng /api/admin/posts).
 * - Member: gửi đề xuất (post_create) → ban quản trị duyệt.
 */
export function PostForm({
  isAdmin,
  post,
  resubmit,
}: {
  isAdmin: boolean;
  post?: PostOut;
  // Sửa & gửi lại đề xuất bản tin đã bị từ chối (ảnh cũ đã bị gỡ khi từ chối).
  resubmit?: { id: string; payload: Record<string, unknown> } | null;
}) {
  const router = useRouter();
  const old = (resubmit?.payload ?? {}) as Partial<Record<keyof Values, string | null>>;
  const [v, setV] = useState<Values>({
    title: post?.title ?? old.title ?? "",
    category: post?.category ?? (old.category as PostCategory | undefined) ?? "announcement",
    excerpt: post?.excerpt ?? old.excerpt ?? "",
    body_md: post?.body_md ?? old.body_md ?? "",
    event_date: post?.event_date ?? old.event_date ?? "",
    event_place: post?.event_place ?? old.event_place ?? "",
    pinned: post?.pinned ?? false,
  });
  const [cover, setCover] = useState<Attached[]>(post?.cover ? [{ media: post.cover, caption: "" }] : []);
  const [files, setFiles] = useState<Attached[]>((post?.media ?? []).map((media) => ({ media, caption: "" })));
  const [uploading, setUploading] = useState(0);
  const busy = (b: boolean) => setUploading((n) => n + (b ? 1 : -1));
  const proposal = useSubmitRequest(false, resubmit?.id);
  const idem = useIdempotencyKey();
  const [notify, setNotify] = useState(true);
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Values>(k: K, value: Values[K]) => setV((s) => ({ ...s, [k]: value }));
  const firstPublish = !post || post.published_at === null;

  function payload() {
    return {
      title: v.title.trim(),
      category: v.category,
      excerpt: v.excerpt.trim() || null,
      body_md: v.body_md,
      event_date: v.event_date || null,
      event_place: v.event_place.trim() || null,
      cover_media_id: cover[0]?.media.id ?? null,
      media_ids: files.map((a) => a.media.id),
    };
  }

  async function submit(publish: boolean) {
    setPending(true);
    setError(null);
    if (!isAdmin) {
      const created = await proposal.submit("post_create", payload());
      setPending(false);
      if (created) router.push(`/requests/${created.id}`);
      return;
    }
    const body = { ...payload(), pinned: v.pinned, publish, notify };
    const res = post
      ? await api.PUT("/api/admin/posts/{post_id}", { params: { path: { post_id: post.id } }, body })
      : await api.POST("/api/admin/posts", { body, headers: { [IDEMPOTENCY_HEADER]: idem.get() } });
    setPending(false);
    if (!res.data) return setError(errorMessage(res.error));
    idem.reset();
    router.push(publish ? `/news/${res.data.id}` : "/admin/posts");
    router.refresh();
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(true);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      {error && <Alert kind="error">{error}</Alert>}
      {!isAdmin && (
        <Alert kind="info">Bản tin của bạn sẽ được ban quản trị xem và duyệt trước khi hiện cho mọi người.</Alert>
      )}
      <Field label="Tiêu đề *" value={v.title} onChange={(e) => set("title", e.target.value)} required minLength={3} maxLength={300} placeholder="Ví dụ: Thông báo họp họ cuối năm" />
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="post-category" className="font-medium">Loại bản tin *</label>
          <select id="post-category" className={SELECT} value={v.category} onChange={(e) => set("category", e.target.value as PostCategory)}>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <Field label="Ngày diễn ra (nếu là sự kiện)" type="date" value={v.event_date} onChange={(e) => set("event_date", e.target.value)} />
      </div>
      <Field label="Địa điểm" value={v.event_place} onChange={(e) => set("event_place", e.target.value)} maxLength={300} placeholder="Ví dụ: Nhà thờ họ, thôn Đông" />
      <TextArea label="Tóm tắt" hint="Một hai câu hiện ở danh sách bản tin." value={v.excerpt} onChange={(e) => set("excerpt", e.target.value)} maxLength={600} />

      <MediaUploader
        label="Ảnh bìa"
        hint="Ảnh ngang hiện ở đầu bản tin và trên trang chủ (không bắt buộc)."
        value={cover}
        onChange={setCover}
        multiple={false}
        onBusyChange={busy}
      />

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-medium">Nội dung</span>
          <div className="grid grid-flow-col gap-1 rounded-full bg-paper-dark p-1 text-sm">
            {[false, true].map((p) => (
              <button
                key={String(p)}
                type="button"
                aria-pressed={preview === p}
                onClick={() => setPreview(p)}
                className={`rounded-full px-3 py-1 font-medium ${preview === p ? "shadow-soft bg-surface" : "text-ink-soft"}`}
              >
                {p ? "Xem trước" : "Soạn"}
              </button>
            ))}
          </div>
        </div>
        {preview ? (
          <div className="prose-giapha min-h-64 rounded-xl border border-line bg-surface px-5 py-3 text-lg">
            {v.body_md.trim() ? <ReactMarkdown skipHtml>{v.body_md}</ReactMarkdown> : <p className="text-ink-soft">Chưa có nội dung.</p>}
          </div>
        ) : (
          <textarea
            aria-label="Nội dung"
            value={v.body_md}
            onChange={(e) => set("body_md", e.target.value)}
            maxLength={50000}
            className="min-h-64 w-full rounded-xl border border-line bg-surface px-4 py-3 text-lg leading-relaxed focus:border-ink-soft focus:ring-4 focus:ring-bronze/20 focus:outline-none"
            placeholder={"Viết nội dung bản tin.\n\nMẹo: **chữ đậm**, - gạch đầu dòng, # Tiêu đề nhỏ"}
          />
        )}
      </div>

      <MediaUploader
        label="Ảnh & tài liệu đính kèm"
        hint="Ảnh buổi lễ, danh sách công đức (PDF)… hiện ở cuối bản tin."
        value={files}
        onChange={setFiles}
        allowDocuments
        onBusyChange={busy}
      />

      {isAdmin ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-paper-dark p-5">
          <label className="flex items-center gap-3">
            <input type="checkbox" className="size-5 accent-son" checked={v.pinned} onChange={(e) => set("pinned", e.target.checked)} />
            Ghim lên đầu trang bản tin
          </label>
          {firstPublish && (
            <label className="flex items-center gap-3">
              <input type="checkbox" className="size-5 accent-son" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
              Báo cho mọi thành viên khi đăng (chuông trong web và các máy đã bật thông báo)
            </label>
          )}
        </div>
      ) : (
        <>
          {!proposal.conflict && (
            <TextArea label="Ghi chú cho ban quản trị (tuỳ chọn)" value={proposal.note} onChange={(e) => proposal.setNote(e.target.value)} maxLength={2000} />
          )}
          {proposal.panel}
        </>
      )}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending || uploading > 0 || v.title.trim().length < 3 || (!isAdmin && !!proposal.conflict && !proposal.ready)}>
          {uploading > 0 ? "Đang tải ảnh…" : pending ? "Đang lưu…" : !isAdmin ? "Gửi đề xuất" : firstPublish ? "Đăng ngay" : "Lưu thay đổi"}
        </Button>
        {isAdmin && (
          <Button type="button" variant="secondary" disabled={pending || uploading > 0 || v.title.trim().length < 3} onClick={() => submit(false)}>
            {firstPublish ? "Lưu nháp" : "Gỡ xuống thành nháp"}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Huỷ
        </Button>
      </div>
    </form>
  );
}

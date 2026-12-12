"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { IssueList, type Issue } from "@/components/requests/IssueList";
import type { RequestDetail } from "@/components/requests/RequestView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { FIELD_LABELS } from "@/lib/person";

type P = Record<string, unknown>;

/** Các trường đơn giản (chữ/số) admin được sửa nhanh trước khi duyệt. */
function editableFields(r: RequestDetail): { path: "person" | "changes" | null; data: P } | null {
  const payload = r.payload as P;
  if (r.kind === "person_create") return { path: "person", data: (payload.person ?? {}) as P };
  if (r.kind === "person_update") return { path: "changes", data: (payload.changes ?? {}) as P };
  if (r.kind === "post_create") {
    // Bản tin: sửa trực tiếp các trường ở gốc payload (trừ loại tin).
    const { category: _category, cover_media_id: _cover, media_ids: _media, ...rest } = payload;
    void _category;
    void _cover;
    void _media;
    return { path: null, data: { title: "", excerpt: null, event_place: null, body_md: "", ...rest } };
  }
  return null;
}

const POST_LABELS: Record<string, string> = {
  title: "Tiêu đề",
  excerpt: "Tóm tắt",
  body_md: "Nội dung",
  event_place: "Địa điểm",
  event_date: "Ngày diễn ra (YYYY-MM-DD)",
};
const LONG_TEXT = new Set(["bio_md", "body_md", "excerpt"]);

export function RequestReview({ r }: { r: RequestDetail }) {
  const router = useRouter();
  const [issues, setIssues] = useState<Issue[]>(r.issues);
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"approve" | "reject" | null>(null);
  const editable = editableFields(r);
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});

  const names = Object.fromEntries(r.persons.map((p) => [p.id, p.full_name]));
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const allAcked = warnings.every((w) => acked.has(w.key));

  function overridePayload(): P | null {
    if (!editable || Object.keys(edits).length === 0) return null;
    const data = { ...editable.data };
    for (const [k, v] of Object.entries(edits)) {
      const orig = editable.data[k];
      data[k] = v.trim() === "" ? null : typeof orig === "number" ? Number(v) : v.trim();
    }
    return editable.path ? { ...(r.payload as P), [editable.path]: data } : { ...(r.payload as P), ...data };
  }

  async function act(action: "approve" | "reject") {
    setPending(action);
    setError(null);
    const body = { note: note.trim() || null, acknowledged: [...acked], payload: action === "approve" ? overridePayload() : null };
    const res =
      action === "approve"
        ? await api.POST("/api/admin/requests/{request_id}/approve", { params: { path: { request_id: r.id } }, body })
        : await api.POST("/api/admin/requests/{request_id}/reject", { params: { path: { request_id: r.id } }, body });
    setPending(null);
    if (res.data) {
      router.refresh();
      return;
    }
    const detail = (res.error as { detail?: { message?: string; issues?: Issue[] } })?.detail;
    if (detail && typeof detail === "object" && Array.isArray(detail.issues)) {
      setIssues(detail.issues);
      setError(detail.message ?? "Có vấn đề cần xử lý.");
    } else {
      setError(errorMessage(res.error));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {issues.length > 0 ? (
        <>
          <h3 className="font-semibold">Kiểm tra tự động</h3>
          <IssueList
            issues={issues}
            acked={acked}
            personNames={names}
            onToggle={(k) =>
              setAcked((prev) => {
                const next = new Set(prev);
                if (next.has(k)) next.delete(k);
                else next.add(k);
                return next;
              })
            }
          />
          {warnings.length > 0 && <p className="text-sm text-ink-soft">Tick từng cảnh báo sau khi đã kiểm tra kỹ thì mới duyệt được.</p>}
        </>
      ) : (
        <Alert kind="success">Không phát hiện trùng lặp hay xung đột.</Alert>
      )}

      {editable && (
        <div className="flex flex-col gap-3">
          <button type="button" className="self-start text-sm font-medium text-son hover:underline" onClick={() => setEditing(!editing)}>
            {editing ? "Ẩn phần sửa" : "Sửa nội dung trước khi duyệt…"}
          </button>
          {editing && (
            <div className="grid gap-3 rounded-xl border border-line bg-paper p-4 sm:grid-cols-2">
              {Object.entries(editable.data)
                .filter(([k, v]) => k !== "avatar_media_id" && (v === null || typeof v === "string" || typeof v === "number"))
                .map(([k, v]) => (
                  <label key={k} className={`flex flex-col gap-1 ${LONG_TEXT.has(k) ? "sm:col-span-2" : ""}`}>
                    <span className="text-sm font-medium">{(r.kind === "post_create" ? POST_LABELS[k] : FIELD_LABELS[k]) ?? k}</span>
                    {LONG_TEXT.has(k) ? (
                      <textarea
                        className="min-h-28 rounded-lg border border-line bg-surface px-3 py-2"
                        value={edits[k] ?? (v == null ? "" : String(v))}
                        onChange={(e) => setEdits({ ...edits, [k]: e.target.value })}
                      />
                    ) : (
                      <input
                        className="rounded-lg border border-line bg-surface px-3 py-2"
                        type={typeof v === "number" ? "number" : "text"}
                        value={edits[k] ?? (v == null ? "" : String(v))}
                        onChange={(e) => setEdits({ ...edits, [k]: e.target.value })}
                      />
                    )}
                  </label>
                ))}
              <p className="text-sm text-ink-soft sm:col-span-2">Nội dung gốc và bản đã sửa đều được ghi vào nhật ký.</p>
            </div>
          )}
        </div>
      )}

      <TextArea
        label="Ghi chú (gửi cho người đề xuất; bắt buộc khi từ chối)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={2000}
      />
      {error && <Alert kind="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button disabled={pending !== null || errors.length > 0 || !allAcked} onClick={() => act("approve")}>
          {pending === "approve" ? "Đang duyệt…" : "Duyệt"}
        </Button>
        <Button variant="secondary" disabled={pending !== null || note.trim().length < 3} onClick={() => act("reject")}>
          {pending === "reject" ? "Đang xử lý…" : "Từ chối"}
        </Button>
      </div>
      {errors.length > 0 && (
        <p className="text-sm text-son">Đề xuất có lỗi chặn nên không thể duyệt. Hãy từ chối kèm hướng dẫn sửa.</p>
      )}
    </div>
  );
}

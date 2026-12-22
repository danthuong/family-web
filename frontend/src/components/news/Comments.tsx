"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { components } from "@/lib/api/schema";
import { formatDateTime } from "@/lib/format";
import { IDEMPOTENCY_HEADER, useIdempotencyKey } from "@/lib/idempotency";

type Comment = components["schemas"]["CommentOut"];
type Page = components["schemas"]["CommentPage"];

const MAX = 2000;
const FIELD =
  "w-full rounded-2xl border border-line bg-surface px-4 py-3 text-lg placeholder:text-ink-soft focus:border-son focus:outline-none";

export function Comments({ postId, initial, total }: { postId: string; initial: Page; total: number }) {
  const [items, setItems] = useState(initial.items);
  const [hasOlder, setHasOlder] = useState(initial.has_older);
  const [count, setCount] = useState(total);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const idem = useIdempotencyKey();

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError("");
    const res = await api.POST("/api/posts/{post_id}/comments", {
      params: { path: { post_id: postId } },
      headers: { [IDEMPOTENCY_HEADER]: idem.get() },
      body: { body },
    });
    if (res.data) {
      const added = res.data;
      setItems((list) => [...list.filter((c) => c.id !== added.id), added]);
      setCount((n) => n + 1);
      setBody("");
      idem.reset();
    } else {
      setError(errorMessage(res.error));
    }
    setBusy(false);
  }

  async function older() {
    setBusy(true);
    setError("");
    const res = await api.GET("/api/posts/{post_id}/comments", {
      params: { path: { post_id: postId }, query: { before: items[0]?.id } },
    });
    if (res.data) {
      const page = res.data;
      setItems((list) => [...page.items, ...list]);
      setHasOlder(page.has_older);
    } else {
      setError(errorMessage(res.error));
    }
    setBusy(false);
  }

  return (
    <section id="binh-luan" aria-labelledby="comments-title" className="scroll-mt-28">
      <h2 id="comments-title" className="mb-6 text-2xl font-extrabold tracking-tight">
        Bình luận{count > 0 && <span className="ml-2 font-medium text-ink-soft tabular-nums">{count}</span>}
      </h2>

      {hasOlder && (
        <button type="button" onClick={older} disabled={busy} className="mb-5 font-semibold text-son hover:underline">
          Xem bình luận cũ hơn
        </button>
      )}
      {items.length === 0 ? (
        <p className="mb-6 text-ink-soft">Chưa có bình luận nào. Bạn viết lời đầu tiên nhé.</p>
      ) : (
        <ul className="mb-8 flex flex-col gap-6">
          {items.map((c) => (
            <Item
              key={c.id}
              comment={c}
              onChange={(next) => setItems((list) => list.map((x) => (x.id === next.id ? next : x)))}
              onDelete={() => {
                setItems((list) => list.filter((x) => x.id !== c.id));
                setCount((n) => Math.max(0, n - 1));
              }}
            />
          ))}
        </ul>
      )}

      <form onSubmit={send} className="flex flex-col gap-3">
        <label htmlFor="comment" className="sr-only">
          Viết bình luận
        </label>
        <textarea
          id="comment"
          rows={3}
          maxLength={MAX}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            idem.reset(); // nội dung khác thì là bình luận khác
          }}
          placeholder="Viết bình luận…"
          className={FIELD}
        />
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-ink-soft tabular-nums">{body.length > MAX - 200 && `Còn ${MAX - body.length} ký tự`}</span>
          <Button type="submit" disabled={busy || !body.trim()}>
            {busy ? "Đang gửi…" : "Gửi bình luận"}
          </Button>
        </div>
        {error && <Alert kind="error">{error}</Alert>}
      </form>
    </section>
  );
}

function Item({
  comment,
  onChange,
  onDelete,
}: {
  comment: Comment;
  onChange: (c: Comment) => void;
  onDelete: () => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const [draft, setDraft] = useState(comment.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = { params: { path: { comment_id: comment.id } } };

  async function save() {
    setBusy(true);
    setError("");
    const res = await api.PUT("/api/comments/{comment_id}", { ...path, body: { body: draft } });
    if (res.data) {
      onChange(res.data);
      setMode("view");
    } else {
      setError(errorMessage(res.error));
    }
    setBusy(false);
  }

  async function remove() {
    setBusy(true);
    setError("");
    const res = await api.DELETE("/api/comments/{comment_id}", path);
    if (res.error && res.response.status !== 404) {
      setError(errorMessage(res.error));
      setBusy(false);
      return;
    }
    onDelete();
  }

  const initial = comment.author_name.trim().split(/\s+/).pop()?.[0]?.toUpperCase() ?? "?";
  const action = "min-h-9 font-semibold text-ink-soft hover:text-ink";

  return (
    <li className="flex gap-4">
      <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-paper-dark font-bold">
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <strong>{comment.author_name}</strong>
          <span className="text-sm text-ink-soft">
            {formatDateTime(comment.created_at)}
            {comment.edited && " · đã sửa"}
          </span>
        </p>
        {mode === "edit" ? (
          <div className="mt-2 flex flex-col gap-3">
            <textarea
              aria-label="Sửa bình luận"
              rows={3}
              maxLength={MAX}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className={FIELD}
            />
            <div className="flex gap-3">
              <Button onClick={save} disabled={busy || !draft.trim()}>
                Lưu
              </Button>
              <Button variant="ghost" onClick={() => setMode("view")} disabled={busy}>
                Huỷ
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-1 text-lg leading-relaxed break-words whitespace-pre-wrap">{comment.body}</p>
        )}
        {mode === "view" && comment.can_delete && (
          <div className="mt-1 flex gap-5 text-sm">
            {comment.mine && (
              <button
                type="button"
                className={action}
                onClick={() => {
                  setDraft(comment.body);
                  setMode("edit");
                }}
              >
                Sửa
              </button>
            )}
            <button type="button" className={action} onClick={() => setMode("confirm")}>
              Xoá
            </button>
          </div>
        )}
        {mode === "confirm" && (
          <div className="mt-1 flex flex-wrap items-center gap-5 text-sm">
            <span>Xoá bình luận này?</span>
            <button type="button" className="min-h-9 font-semibold text-danger" onClick={remove} disabled={busy}>
              Xoá
            </button>
            <button type="button" className={action} onClick={() => setMode("view")} disabled={busy}>
              Giữ lại
            </button>
          </div>
        )}
        {error && (
          <div className="mt-2">
            <Alert kind="error">{error}</Alert>
          </div>
        )}
      </div>
    </li>
  );
}

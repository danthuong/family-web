"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { TextArea } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { IDEMPOTENCY_HEADER, useIdempotencyKey } from "@/lib/idempotency";
import type { components } from "@/lib/api/schema";
import { IssueList, type Issue } from "./IssueList";

type Kind = components["schemas"]["RequestKind"];
export type RequestOut = components["schemas"]["RequestOut"];

type Conflict = { message: string; issues: Issue[]; candidates: unknown[] };

function asConflict(error: unknown): Conflict | null {
  const detail = (error as { detail?: unknown })?.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "issues" in detail) {
    return detail as Conflict;
  }
  return null;
}

/**
 * Gửi đề xuất với luồng xử lý cảnh báo:
 * - lỗi chặn → hiện lỗi, không gửi được;
 * - cảnh báo → member phải ghi lý do, admin phải tick từng cảnh báo rồi gửi lại.
 */
export function useSubmitRequest(isAdmin: boolean, resubmitOf?: string | null) {
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const idem = useIdempotencyKey();

  async function submit(kind: Kind, payload: Record<string, unknown>): Promise<RequestOut | null> {
    setPending(true);
    setError(null);
    const { data, error } = await api.POST("/api/requests", {
      body: { kind, payload, note: note.trim() || null, acknowledged: [...acked], resubmit_of: resubmitOf ?? null },
      headers: { [IDEMPOTENCY_HEADER]: idem.get() },
    });
    setPending(false);
    if (data) {
      setConflict(null);
      idem.reset();
      return data;
    }
    const c = asConflict(error);
    if (c) setConflict(c);
    else setError(errorMessage(error));
    return null;
  }

  const hasErrors = conflict?.issues.some((i) => i.severity === "error") ?? false;
  const warnings = conflict?.issues.filter((i) => i.severity === "warning") ?? [];
  const ready = !hasErrors && (isAdmin ? warnings.every((w) => acked.has(w.key)) : warnings.length === 0 || note.trim().length > 0);

  function reset() {
    setConflict(null);
    setAcked(new Set());
    setError(null);
  }

  const panel = (
    <div className="flex flex-col gap-3">
      {error && <Alert kind="error">{error}</Alert>}
      {conflict && (
        <>
          <Alert kind={hasErrors ? "error" : "info"}>{conflict.message}</Alert>
          <IssueList
            issues={conflict.issues}
            acked={isAdmin ? acked : undefined}
            onToggle={(k) =>
              setAcked((prev) => {
                const next = new Set(prev);
                if (next.has(k)) next.delete(k);
                else next.add(k);
                return next;
              })
            }
          />
          {!isAdmin && !hasErrors && warnings.length > 0 && (
            <TextArea
              label="Lý do / giải thích cho ban quản trị"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
              placeholder="Ví dụ: Đây là người khác, cùng tên với chú họ; tôi đã hỏi bác Hai xác nhận."
            />
          )}
        </>
      )}
    </div>
  );

  return { submit, pending, panel, ready, conflict, reset, note, setNote };
}

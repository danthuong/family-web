import { Badge } from "@/components/ui/Badge";
import { formatDateTime } from "@/lib/format";
import { KIND_LABELS, STATUS_LABELS } from "@/lib/person";
import type { RequestOut } from "./useSubmitRequest";

export const STATUS_TONE: Record<string, "neutral" | "son" | "bronze" | "green" | "red"> = {
  pending: "bronze",
  approved: "green",
  rejected: "red",
  withdrawn: "neutral",
  superseded: "neutral",
};

export function RequestBadges({ r }: { r: RequestOut }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone="son">{KIND_LABELS[r.kind] ?? r.kind}</Badge>
      <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABELS[r.status] ?? r.status}</Badge>
      {r.status === "pending" && r.warning_count > 0 && <Badge tone="red">{r.warning_count} cảnh báo</Badge>}
    </span>
  );
}

export function RequestHistory({ r }: { r: RequestOut }) {
  return (
    <div className="flex flex-col gap-1 text-sm text-ink-soft">
      <p>
        Gửi bởi <strong className="text-ink">{r.submitted_by_name ?? "?"}</strong> lúc {formatDateTime(r.submitted_at)}
      </p>
      {r.submitter_note && <p className="rounded-lg bg-paper px-3 py-2 text-ink">Ghi chú của người gửi: “{r.submitter_note}”</p>}
      {r.reviewed_at && (
        <p>
          {r.status === "approved" ? "Duyệt" : r.status === "rejected" ? "Từ chối" : "Xử lý"} bởi{" "}
          <strong className="text-ink">{r.reviewed_by_name ?? "?"}</strong> lúc {formatDateTime(r.reviewed_at)}
        </p>
      )}
      {r.review_note && <p className="rounded-lg bg-paper px-3 py-2 text-ink">Ghi chú duyệt: “{r.review_note}”</p>}
    </div>
  );
}

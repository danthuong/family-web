import Link from "next/link";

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
      {r.resubmitted_from_id && <Badge tone="neutral">Gửi lại</Badge>}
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

/** Đường dẫn để sửa & gửi lại một đề xuất bị từ chối (chỉ các loại có form). */
export function resubmitHref(r: RequestOut): string | null {
  const payload = r.payload as { person_id?: string };
  if (r.kind === "person_create") return `/people/new?from=${r.id}`;
  if (r.kind === "person_update" && payload.person_id) return `/people/${payload.person_id}/edit?from=${r.id}`;
  if (r.kind === "post_create") return `/news/new?from=${r.id}`;
  return null;
}

/** Bản gửi lại: cho xem lần gửi trước và nhận xét khi đó. Bản bị từ chối: link tới bản gửi lại. */
export function RequestLineage({
  previous,
  resubmittedAsId,
  base,
}: {
  previous?: RequestOut | null;
  resubmittedAsId?: string | null;
  base: "/requests" | "/admin/requests";
}) {
  if (!previous && !resubmittedAsId) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-paper px-4 py-3 text-sm">
      {previous && (
        <>
          <p>
            Đây là bản gửi lại của{" "}
            <Link href={`${base}/${previous.id}`} className="font-medium text-son underline">
              đề xuất ngày {formatDateTime(previous.submitted_at)}
            </Link>{" "}
            ({STATUS_LABELS[previous.status] ?? previous.status}
            {previous.reviewed_by_name ? ` bởi ${previous.reviewed_by_name}` : ""}).
          </p>
          {previous.review_note && <p className="text-ink-soft">Nhận xét lần trước: “{previous.review_note}”</p>}
        </>
      )}
      {resubmittedAsId && (
        <p>
          Đề xuất này đã được sửa và{" "}
          <Link href={`${base}/${resubmittedAsId}`} className="font-medium text-son underline">
            gửi lại
          </Link>
          .
        </p>
      )}
    </div>
  );
}

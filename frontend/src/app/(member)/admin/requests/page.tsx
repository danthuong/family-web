import Link from "next/link";

import { RequestBadges } from "@/components/requests/RequestMeta";
import { serverApi } from "@/lib/api/server";
import { formatDateTime } from "@/lib/format";

const TABS = [
  { key: "pending", label: "Chờ duyệt" },
  { key: "approved", label: "Đã duyệt" },
  { key: "rejected", label: "Đã từ chối" },
  { key: "withdrawn", label: "Đã rút" },
] as const;
type Status = (typeof TABS)[number]["key"];

export default async function AdminRequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  const sp = await searchParams;
  const status = (TABS.find((t) => t.key === sp.status)?.key ?? "pending") as Status;
  const api = await serverApi();
  const { data } = await api.GET("/api/admin/requests", { params: { query: { status, limit: 100 } } });
  const items = data?.items ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/requests?status=${t.key}`}
            className={`rounded-full px-4 py-1.5 text-sm font-medium ${status === t.key ? "bg-son text-on-son" : "border border-line bg-surface"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {status === "pending" && items.length > 0 && (
        <p className="text-sm text-ink-soft">Cũ nhất ở trên. Đề xuất có cảnh báo cần xem kỹ hơn.</p>
      )}
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">Không có đề xuất nào.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 hover:border-bronze">
                <div>
                  <p className="font-semibold">{r.target_name ?? "—"}</p>
                  <p className="text-sm text-ink-soft">
                    {r.submitted_by_name} · {formatDateTime(r.submitted_at)}
                    {r.reviewed_by_name ? ` · xử lý bởi ${r.reviewed_by_name}` : ""}
                  </p>
                </div>
                <RequestBadges r={r} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";

import { RequestReview } from "@/components/admin/RequestReview";
import { IssueList } from "@/components/requests/IssueList";
import { RequestBadges, RequestHistory, RequestLineage } from "@/components/requests/RequestMeta";
import { RequestView } from "@/components/requests/RequestView";
import { serverApi } from "@/lib/api/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminRequestPage({ params }: PageProps<"/admin/requests/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const api = await serverApi();
  const { data: r } = await api.GET("/api/admin/requests/{request_id}", { params: { path: { request_id: id } } });
  if (!r) notFound();
  const names = Object.fromEntries(r.persons.map((p) => [p.id, p.full_name]));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/admin/requests" className="text-sm text-son hover:underline">
            ← Danh sách đề xuất
          </Link>
          <RequestBadges r={r} />
        </div>
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
          <RequestView r={r} />
          <RequestHistory r={r} />
        </section>
        <RequestLineage previous={r.previous} resubmittedAsId={r.resubmitted_as_id} base="/admin/requests" />
        {r.related_pending.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
            Còn {r.related_pending.length} đề xuất khác đang chờ cho cùng người này:{" "}
            {r.related_pending.map((rid, i) => (
              <Link key={rid} href={`/admin/requests/${rid}`} className="mr-2 underline">
                #{i + 1}
              </Link>
            ))}
          </div>
        )}
        <section className="rounded-2xl border border-line bg-surface p-5">
          {r.status === "pending" ? (
            <RequestReview r={r} />
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-ink-soft">Đề xuất đã được xử lý.</p>
              {r.issues.length > 0 && <IssueList issues={r.issues} personNames={names} />}
              {r.acknowledged_issues.length > 0 && (
                <p className="text-sm text-ink-soft">Người duyệt đã xác nhận kiểm tra {r.acknowledged_issues.length} cảnh báo.</p>
              )}
            </div>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-3">
        {r.candidates.length > 0 && (
          <section className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
            <h2 className="font-semibold text-amber-950">Có thể trùng với</h2>
            <ul className="mt-2 flex flex-col gap-2">
              {r.candidates.map((c) => (
                <li key={c.id} className="rounded-lg bg-surface px-3 py-2">
                  <Link href={`/people/${c.id}`} target="_blank" className="font-semibold text-son hover:underline">
                    {c.full_name}
                  </Link>
                  <span className={`ml-2 rounded px-1.5 text-xs font-semibold ${c.score >= 70 ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900"}`}>
                    {c.score >= 70 ? "Rất có thể trùng" : "Có thể trùng"}
                  </span>
                  <p className="text-sm text-ink-soft">
                    {[c.birth_y ? `sinh ${c.birth_y}` : null, c.generation ? `đời ${c.generation}` : null].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-xs text-ink-soft">{c.reasons.join(" · ")}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {r.persons.length > 0 && (
          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-semibold">Người liên quan</h2>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm">
              {r.persons.map((p) => (
                <li key={p.id}>
                  <Link href={`/people/${p.id}`} target="_blank" className="text-son hover:underline">
                    {p.full_name}
                  </Link>{" "}
                  <span className="text-ink-soft">
                    {[p.birth_y, p.generation ? `đời ${p.generation}` : null].filter(Boolean).join(" · ")}
                  </span>{" "}
                  <Link href={`/tree?root=${p.id}&focus=1`} target="_blank" className="text-xs text-ink-soft underline">
                    trên cây
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}

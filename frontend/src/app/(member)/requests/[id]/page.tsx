import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { IssueList } from "@/components/requests/IssueList";
import { RequestBadges, RequestHistory, RequestLineage, resubmitHref } from "@/components/requests/RequestMeta";
import { RequestView } from "@/components/requests/RequestView";
import { WithdrawButton } from "@/components/requests/WithdrawButton";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function RequestPage({ params }: PageProps<"/requests/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const me = await requireMember();
  const api = await serverApi();
  const { data: r } = await api.GET("/api/requests/{request_id}", { params: { path: { request_id: id } } });
  if (!r) notFound();
  if (me.role === "admin" && r.status === "pending") redirect(`/admin/requests/${id}`);
  const names = Object.fromEntries(r.persons.map((p) => [p.id, p.full_name]));
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">Đề xuất</h1>
        <RequestBadges r={r} />
      </div>
      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
        <RequestView r={r} />
        <RequestHistory r={r} />
      </section>
      <RequestLineage previous={r.previous} resubmittedAsId={r.resubmitted_as_id} base="/requests" />
      {r.status === "rejected" && !r.resubmitted_as_id && resubmitHref(r) && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-5">
          <p className="min-w-0 flex-1 text-ink-soft">
            Đề xuất chưa được duyệt. Bạn có thể sửa lại theo nhận xét của ban quản trị rồi gửi lại.
          </p>
          <Link
            href={resubmitHref(r)!}
            className="press rounded-full bg-son px-5 py-2.5 font-semibold text-on-son transition-colors hover:bg-son-dark"
          >
            Sửa và gửi lại
          </Link>
        </div>
      )}
      {r.issues.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Kiểm tra tự động</h2>
          <IssueList issues={r.issues} personNames={names} />
        </section>
      )}
      {r.status === "pending" && <WithdrawButton id={r.id} />}
    </div>
  );
}

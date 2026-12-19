import Link from "next/link";

import { Badge } from "@/components/ui/Badge";
import { serverApi } from "@/lib/api/server";
import { categoryLabel, formatLongDate } from "@/lib/posts";

export default async function AdminPostsPage() {
  const api = await serverApi();
  const [{ data }, { data: pending }] = await Promise.all([
    api.GET("/api/admin/posts", { params: { query: { limit: 100 } } }),
    api.GET("/api/admin/requests", { params: { query: { status: "pending", limit: 100 } } }),
  ]);
  const proposals = (pending?.items ?? []).filter((r) => r.kind === "post_create");
  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-ink-soft">Bản tin admin đăng hiện ngay; bản tin thành viên gửi nằm ở mục Đề xuất chờ duyệt.</p>
        <Link href="/news/new" className="press rounded-full bg-son px-5 py-2.5 font-semibold text-on-son hover:bg-son-dark">
          + Đăng bản tin
        </Link>
      </div>

      {proposals.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">Thành viên gửi, chờ duyệt ({proposals.length})</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
            {proposals.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-paper-dark">
                  <span className="font-semibold">{r.target_name ?? "Bản tin"}</span>
                  <span className="text-sm text-ink-soft">
                    {r.submitted_by_name} · {formatLongDate(r.submitted_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">Tất cả bản tin ({data?.total ?? 0})</h2>
        {items.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-line p-8 text-center text-ink-soft">Chưa có bản tin nào.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
            {items.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    {p.published_at ? <Badge tone="green">Đã đăng</Badge> : <Badge tone="neutral">Nháp</Badge>}
                    {p.pinned && <Badge tone="son">Ghim</Badge>}
                    <span className="text-sm text-ink-soft">{categoryLabel(p.category)}</span>
                  </p>
                  <p className="mt-1 truncate text-lg font-semibold">{p.title}</p>
                  <p className="text-sm text-ink-soft">
                    {p.published_at ? formatLongDate(p.published_at) : "Chưa đăng"}
                    {p.author_name ? ` · ${p.author_name}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  {p.published_at && (
                    <Link href={`/news/${p.id}`} className="press rounded-full border border-line px-4 py-2 text-sm font-semibold hover:bg-paper-dark">
                      Xem
                    </Link>
                  )}
                  <Link href={`/news/${p.id}/edit`} className="press rounded-full border border-line px-4 py-2 text-sm font-semibold hover:bg-paper-dark">
                    Sửa
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

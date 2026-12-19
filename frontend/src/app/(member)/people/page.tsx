import Link from "next/link";

import { PersonRow } from "@/components/people/PersonRow";
import { serverApi } from "@/lib/api/server";

const PAGE = 50;

export default async function PeoplePage({ searchParams }: PageProps<"/people">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const gen = typeof sp.gen === "string" && /^\d{1,3}$/.test(sp.gen) ? Number(sp.gen) : undefined;
  const page = typeof sp.page === "string" && /^\d{1,5}$/.test(sp.page) ? Math.max(1, Number(sp.page)) : 1;

  const api = await serverApi();
  const [{ data }, { data: clan }, { data: loose }] = await Promise.all([
    api.GET("/api/people", {
      params: { query: { q: q || undefined, generation: gen, limit: PAGE, offset: (page - 1) * PAGE } },
    }),
    api.GET("/api/clan"),
    api.GET("/api/people/unattached"),
  ]);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const link = (over: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    const merged = { q: q || undefined, gen, page: undefined as number | undefined, ...over };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") params.set(k, String(v));
    const s = params.toString();
    return s ? `/people?${s}` : "/people";
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="tracking-tight text-3xl font-bold text-ink">Thành viên</h1>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {loose && loose.length > 0 && (
            <Link href="/people/unattached" className="font-medium text-son hover:underline">
              Nhánh chờ nối ({loose.length})
            </Link>
          )}
          <Link
            href="/people/new"
            className="press rounded-full bg-son px-5 py-2.5 font-semibold text-on-son transition-colors hover:bg-son-dark"
          >
            + Thêm người
          </Link>
        </div>
      </div>

      <form className="flex flex-wrap gap-3" action="/people">
        <input
          name="q"
          defaultValue={q}
          placeholder="Tìm theo tên (gõ không dấu cũng được)…"
          className="min-w-64 flex-1 rounded-lg border border-line bg-surface px-4 py-3"
          maxLength={100}
        />
        {gen && <input type="hidden" name="gen" value={gen} />}
        <button className="press rounded-full bg-son px-5 font-semibold text-on-son hover:bg-son-dark">Tìm</button>
      </form>

      {clan && clan.generation_count > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-soft">Theo đời:</span>
          <Link href={link({ gen: undefined })} className={`rounded-full px-3 py-1 text-sm ${!gen ? "bg-son text-on-son" : "bg-surface border border-line"}`}>
            Tất cả
          </Link>
          {Array.from({ length: clan.generation_count }, (_, i) => i + 1).map((g) => (
            <Link key={g} href={link({ gen: g })} className={`rounded-full px-3 py-1 text-sm ${gen === g ? "bg-son text-on-son" : "bg-surface border border-line"}`}>
              {g}
            </Link>
          ))}
        </div>
      )}

      <p className="text-ink-soft">{total.toLocaleString("vi-VN")} người</p>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">Không tìm thấy ai.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {items.map((p) => (
            <PersonRow key={p.id} p={p} />
          ))}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-4">
          {page > 1 && <Link href={link({ page: page - 1 })} className="text-son hover:underline">← Trang trước</Link>}
          <span className="text-ink-soft">Trang {page}/{pages}</span>
          {page < pages && <Link href={link({ page: page + 1 })} className="text-son hover:underline">Trang sau →</Link>}
        </div>
      )}
    </div>
  );
}

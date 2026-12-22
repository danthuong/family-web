import Link from "next/link";

import { PersonRow } from "@/components/people/PersonRow";
import { serverApi } from "@/lib/api/server";
import { getClan } from "@/lib/session";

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
    getClan(),
    api.GET("/api/people/unattached/count"),
  ]);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  // Xem cả danh sách: chia theo đời cho dễ dò. Khi tìm tên thì giữ thứ tự khớp nhất.
  const groups: { title: string | null; items: typeof items }[] = [];
  for (const p of items) {
    const title = q || gen ? null : p.generation ? `Đời ${p.generation}` : "Chưa rõ đời";
    const last = groups.at(-1);
    if (last && last.title === title) last.items.push(p);
    else groups.push({ title, items: [p] });
  }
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
        <h1 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Thành viên</h1>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {!!loose && (
            <Link href="/people/unattached" className="font-medium text-son hover:underline">
              Nhánh chờ nối ({loose})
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

      <form className="flex gap-3" action="/people">
        <input
          name="q"
          defaultValue={q}
          placeholder="Tìm theo tên (gõ không dấu cũng được)…"
          className="min-w-0 flex-1 rounded-2xl border border-line bg-surface px-4 py-3 text-lg"
          maxLength={100}
        />
        {gen && <input type="hidden" name="gen" value={gen} />}
        <button className="press shrink-0 rounded-full bg-son px-6 font-semibold text-on-son hover:bg-son-dark">Tìm</button>
      </form>

      {clan && clan.generation_count > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-soft">Theo đời:</span>
          <Link href={link({ gen: undefined })} className={`flex min-h-9 min-w-9 items-center justify-center rounded-full px-3 text-sm font-medium ${!gen ? "bg-son text-on-son" : "bg-surface border border-line"}`}>
            Tất cả
          </Link>
          {Array.from({ length: clan.generation_count }, (_, i) => i + 1).map((g) => (
            <Link key={g} href={link({ gen: g })} className={`flex min-h-9 min-w-9 items-center justify-center rounded-full px-3 text-sm font-medium ${gen === g ? "bg-son text-on-son" : "bg-surface border border-line"}`}>
              {g}
            </Link>
          ))}
        </div>
      )}

      <p className="text-ink-soft">{total.toLocaleString("vi-VN")} người</p>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">Không tìm thấy ai.</p>
      ) : (
        <div className="flex flex-col gap-8">
          {groups.map((g, i) => (
            <section key={i}>
              {g.title && (
                <h2 className="mb-3 flex items-center gap-4 text-xl font-bold tracking-tight">
                  {g.title}
                  <span aria-hidden className="h-px flex-1 bg-line" />
                </h2>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {g.items.map((p) => (
                  <PersonRow key={p.id} p={p} />
                ))}
              </div>
            </section>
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

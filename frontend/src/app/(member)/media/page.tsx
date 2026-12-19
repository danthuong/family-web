import type { Metadata } from "next";
import Link from "next/link";

import { MediaGallery } from "@/components/media/MediaGallery";
import { IconPlus } from "@/components/site/Icons";
import { serverApi } from "@/lib/api/server";

export const metadata: Metadata = { title: "Thư viện ảnh" };
const PAGE = 40;
const UUID = /^[0-9a-f-]{36}$/i;
const TABS = [
  { value: undefined, label: "Tất cả" },
  { value: "image", label: "Ảnh" },
  { value: "document", label: "Tài liệu" },
] as const;

export default async function MediaPage({ searchParams }: PageProps<"/media">) {
  const sp = await searchParams;
  const kind = sp.kind === "image" || sp.kind === "document" ? sp.kind : undefined;
  const person = typeof sp.person === "string" && UUID.test(sp.person) ? sp.person : undefined;
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));
  const api = await serverApi();
  const [{ data }, personRes] = await Promise.all([
    api.GET("/api/media", { params: { query: { kind, person_id: person, limit: PAGE, offset: (page - 1) * PAGE } } }),
    person ? api.GET("/api/people/{person_id}", { params: { path: { person_id: person } } }) : Promise.resolve(null),
  ]);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const href = (q: { kind?: string; page?: number }) => {
    const p = new URLSearchParams();
    if (q.kind) p.set("kind", q.kind);
    if (person) p.set("person", person);
    if (q.page && q.page > 1) p.set("page", String(q.page));
    const s = p.toString();
    return s ? `/media?${s}` : "/media";
  };

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Thư viện</h1>
          <p className="mt-3 max-w-xl text-xl text-ink-soft">Ảnh xưa, giấy tờ, gia phả viết tay — kỷ niệm chung của cả họ.</p>
        </div>
        <Link href={person ? `/media/new?person=${person}` : "/media/new"} className="press flex items-center gap-2 rounded-full bg-son px-6 py-3 font-semibold text-on-son hover:bg-son-dark">
          <IconPlus size={18} /> Tải ảnh lên
        </Link>
      </header>

      {personRes?.data && (
        <p className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper-dark px-5 py-3">
          Đang xem ảnh có <Link href={`/people/${person}`} className="font-semibold underline underline-offset-4">{personRes.data.full_name}</Link>
          <Link href={kind ? `/media?kind=${kind}` : "/media"} className="ml-auto text-sm font-semibold text-son hover:underline">
            Bỏ lọc
          </Link>
        </p>
      )}

      <nav aria-label="Loại" className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const active = t.value === kind;
          return (
            <Link
              key={t.label}
              href={href({ kind: t.value })}
              aria-current={active ? "page" : undefined}
              className={`rounded-full border px-4 py-2 font-semibold transition-colors ${active ? "border-son bg-son text-on-son" : "border-line hover:bg-paper-dark"}`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {items.length ? (
        <MediaGallery items={items} />
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-[2rem] border border-dashed border-line bg-paper-dark px-6 py-16 text-center">
          <p className="text-2xl font-extrabold tracking-tight">Chưa có ảnh nào</p>
          <p className="max-w-md text-ink-soft">Nhà bạn còn giữ ảnh cũ của ông bà? Chụp lại bằng điện thoại và tải lên để con cháu cùng xem.</p>
        </div>
      )}

      {total > PAGE && (
        <nav aria-label="Trang" className="flex items-center justify-center gap-3">
          {page > 1 && (
            <Link href={href({ kind, page: page - 1 })} className="press rounded-full border border-line px-5 py-2.5 font-semibold hover:bg-paper-dark">
              ← Trang trước
            </Link>
          )}
          <span className="text-ink-soft">
            Trang {page} / {Math.ceil(total / PAGE)}
          </span>
          {page * PAGE < total && (
            <Link href={href({ kind, page: page + 1 })} className="press rounded-full border border-line px-5 py-2.5 font-semibold hover:bg-paper-dark">
              Trang sau →
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

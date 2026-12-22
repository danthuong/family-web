"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { Avatar } from "@/components/people/Avatar";
import { PersonPicker } from "@/components/people/PersonPicker";
import type { RelationshipOut } from "@/lib/lunar";
import { personHint, type PersonSummary } from "@/lib/person";

/** Chọn hai người; kết quả tính phía server qua query ?a=&b= để link chia sẻ được. */
export function RelationshipPickers({ a, b }: { a: PersonSummary | null; b: PersonSummary | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const go = (na: PersonSummary | null, nb: PersonSummary | null) => {
    const q = new URLSearchParams();
    if (na) q.set("a", na.id);
    if (nb) q.set("b", nb.id);
    router.push(`${pathname}?${q}`);
  };
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end">
      <PersonPicker label="Người thứ nhất" value={a} onChange={(p) => go(p, b)} excludeIds={b ? [b.id] : []} />
      <button
        type="button"
        onClick={() => go(b, a)}
        disabled={!a || !b}
        className="press flex size-12 items-center justify-center justify-self-center rounded-full border border-line text-xl hover:bg-paper-dark disabled:opacity-40 max-sm:rotate-90 sm:mb-1.5"
        aria-label="Đổi chỗ hai người"
      >
        ⇄
      </button>
      <PersonPicker label="Người thứ hai" value={b} onChange={(p) => go(a, p)} excludeIds={a ? [a.id] : []} />
    </div>
  );
}

export function RelationshipResult({ r }: { r: RelationshipOut }) {
  if (!r.found) {
    return (
      <p className="rounded-3xl border border-dashed border-line p-8 text-lg text-ink-soft">
        Chưa xác định được quan hệ giữa <b className="text-ink">{r.a.full_name}</b> và <b className="text-ink">{r.b.full_name}</b>.{" "}
        {r.notes?.length
          ? r.notes.join(" ")
          : "Có thể hai người không cùng huyết thống, hoặc chỉ liên quan qua nhiều lớp thông gia, hoặc cây còn thiếu người nối giữa."}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <Statement who={r.a} other={r.b} term={r.a_to_b} calls={r.a_calls_b} />
        <Statement who={r.b} other={r.a} term={r.b_to_a} calls={r.b_calls_a} />
      </div>
      {r.notes && r.notes.length > 0 && (
        <ul className="flex flex-col gap-1.5 rounded-2xl border border-line bg-paper px-5 py-4 text-ink-soft">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {r.path.length > 1 && (
        <section>
          <h2 className="text-xl font-bold">Đường nối trong gia phả</h2>
          <ol className="mt-4 flex flex-col">
            {r.path.map((p, i) => (
              <li key={`${p.id}-${i}`} className="flex flex-col">
                <Link
                  href={`/people/${p.id}`}
                  className={`flex items-center gap-3 rounded-2xl border bg-surface px-4 py-3 hover:bg-paper-dark ${p.is_placeholder ? "border-dashed border-ink-soft/40" : "border-line"}`}
                >
                  <Avatar url={p.avatar_url} name={p.is_placeholder ? "?" : p.full_name} gender={p.gender} size={40} />
                  <div className="min-w-0">
                    <p className="font-semibold">{p.full_name}</p>
                    <p className="truncate text-sm text-ink-soft">{personHint(p)}</p>
                  </div>
                </Link>
                {i < r.links.length && (
                  <span className="ml-8 border-l-2 border-line py-2 pl-4 text-sm text-ink-soft">{r.links[i]} ↓</span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Statement({ who, other, term, calls }: { who: PersonSummary; other: PersonSummary; term?: string | null; calls?: string | null }) {
  return (
    <div className="rounded-3xl border border-line bg-surface p-6">
      <p className="text-ink-soft">Với {who.full_name},</p>
      <p className="mt-1 text-2xl font-extrabold tracking-tight">
        {other.full_name} là <span className="text-son">{term}</span>
      </p>
      {calls && calls !== term && <p className="mt-2 text-ink-soft">Thường gọi là “{calls}”</p>}
    </div>
  );
}

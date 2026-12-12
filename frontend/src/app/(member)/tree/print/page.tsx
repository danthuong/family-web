import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PrintButton } from "@/components/tree/PrintButton";
import { serverApi } from "@/lib/api/server";
import { clanDisplayName } from "@/lib/clan";
import { lifespan, type PersonSummary } from "@/lib/person";

export const metadata: Metadata = { title: "In phả ký" };

const UUID = /^[0-9a-f-]{36}$/i;
const DEPTHS = [2, 3, 4, 5, 6];

type Node = PersonSummary & { child_count: number };
type Entry = { person: Node; spouses: Node[]; children: Entry[]; number: string };

/** Phả ký dạng đề mục: mỗi người một mục đánh số 1, 1.1, 1.1.2… kèm vợ/chồng, con xếp theo năm sinh. */
export default async function TreePrintPage({ searchParams }: PageProps<"/tree/print">) {
  const sp = await searchParams;
  const root = typeof sp.root === "string" && UUID.test(sp.root) ? sp.root : undefined;
  const depth = DEPTHS.find((d) => String(d) === sp.depth) ?? 4;
  const api = await serverApi();
  const [{ data: tree }, { data: clan }] = await Promise.all([
    api.GET("/api/tree", { params: { query: { root, depth, direction: "down" } } }),
    api.GET("/api/clan"),
  ]);
  if (!tree) notFound();
  if (!tree.root_id) {
    return <p className="text-lg text-ink-soft">Cây gia phả chưa có ai.</p>;
  }

  const byId = new Map(tree.persons.map((p) => [p.id, p as Node]));
  const kids = new Map<string, Node[]>();
  for (const e of tree.parent_child) {
    const c = byId.get(e.child_id);
    if (!c) continue;
    kids.set(e.parent_id, [...(kids.get(e.parent_id) ?? []), c]);
  }
  const spouses = new Map<string, Node[]>();
  for (const u of tree.unions) {
    const a = byId.get(u.partner_a_id);
    const b = byId.get(u.partner_b_id);
    if (a && b) {
      spouses.set(a.id, [...(spouses.get(a.id) ?? []), b]);
      spouses.set(b.id, [...(spouses.get(b.id) ?? []), a]);
    }
  }
  const seen = new Set<string>();
  const build = (p: Node, number: string): Entry => {
    seen.add(p.id);
    const sps = spouses.get(p.id) ?? [];
    // Con chung của hai vợ chồng chỉ ghi dưới người trong họ (tránh lặp).
    const children = (kids.get(p.id) ?? [])
      .filter((c) => !seen.has(c.id))
      .sort((x, y) => (x.birth_y ?? 9999) - (y.birth_y ?? 9999));
    return {
      person: p,
      spouses: sps,
      number,
      children: children.map((c, i) => build(c, `${number}.${i + 1}`)),
    };
  };
  const rootNode = byId.get(tree.root_id);
  if (!rootNode) notFound();
  const outline = build(rootNode, "1");
  const total = seen.size;
  const truncated = tree.persons.some((p) => seen.has(p.id) && p.child_count > (kids.get(p.id)?.length ?? 0));
  const today = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

  return (
    <div className="phaky flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-4xl font-extrabold tracking-[-0.04em]">In phả ký</h1>
          <p className="mt-2 text-ink-soft">
            In theo từng nhánh, tối đa 6 đời mỗi lần. Chọn &quot;Lưu dưới dạng PDF&quot; trong hộp thoại in để lưu file.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 font-medium">Số đời:</span>
            {DEPTHS.map((d) => (
              <Link
                key={d}
                href={`/tree/print?${new URLSearchParams({ ...(root ? { root } : {}), depth: String(d) })}`}
                aria-current={d === depth ? "page" : undefined}
                className={`rounded-full px-4 py-1.5 font-medium ${d === depth ? "bg-son text-on-son" : "border border-line hover:bg-paper-dark"}`}
              >
                {d}
              </Link>
            ))}
          </div>
        </div>
        <PrintButton />
      </div>

      <article className="rounded-3xl border border-line bg-surface p-8 print:rounded-none print:border-0 print:p-0">
        <header className="border-b border-line pb-5 text-center">
          <p className="text-sm font-bold tracking-[0.35em] text-ink-soft uppercase">Phả ký</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight">{clanDisplayName(clan?.name)}</h2>
          <p className="mt-2 text-ink-soft">
            Nhánh {rootNode.full_name}
            {rootNode.generation ? ` (đời ${rootNode.generation})` : ""} · {depth} đời · {total} người (chưa kể vợ/chồng) · in ngày {today}
          </p>
        </header>
        <ol className="mt-6">
          <EntryView e={outline} level={0} />
        </ol>
        {truncated && (
          <p className="mt-6 border-t border-line pt-4 text-sm text-ink-soft">
            Một số người còn con cháu ở đời sau chưa in. Mở phả ký từ hồ sơ của họ (nút &quot;In phả ký nhánh này&quot;) để in tiếp.
          </p>
        )}
      </article>
    </div>
  );
}

function EntryView({ e, level }: { e: Entry; level: number }) {
  const p = e.person;
  const life = lifespan(p);
  return (
    <li className="break-inside-avoid-page" style={{ paddingLeft: level ? "1.5rem" : 0 }}>
      <div className={`py-1.5 ${level ? "border-l border-line pl-3" : ""}`}>
        <p>
          <span className="mr-2 text-sm font-semibold text-ink-soft tabular-nums">{e.number}</span>
          <span className="font-bold">{p.full_name}</span>
          {p.nickname ? <span className="text-ink-soft"> ({p.nickname})</span> : null}
          <span className="text-ink-soft">
            {[p.generation ? ` · Đời ${p.generation}` : "", life ? ` · ${life}` : ""].join("")}
          </span>
        </p>
        {e.spouses.length > 0 && (
          <p className="pl-8 text-sm text-ink-soft">
            {e.spouses
              .map((s) => `${s.gender === "female" ? "Vợ" : s.gender === "male" ? "Chồng" : "Vợ/chồng"}: ${s.full_name}${lifespan(s) ? ` (${lifespan(s)})` : ""}`)
              .join("; ")}
          </p>
        )}
      </div>
      {e.children.length > 0 && (
        <ol>
          {e.children.map((c) => (
            <EntryView key={c.person.id} e={c} level={level + 1} />
          ))}
        </ol>
      )}
    </li>
  );
}

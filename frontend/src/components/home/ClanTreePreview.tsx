import Link from "next/link";

import { Avatar } from "@/components/people/Avatar";
import { IconArrowRight, IconIncense } from "@/components/site/Icons";
import type { components } from "@/lib/api/schema";
import { lifespan } from "@/lib/person";

type Tree = components["schemas"]["TreeOut"];
type Node = components["schemas"]["TreeNode"];

/** Tấm phả đồ thu nhỏ trên trang chủ: Thủy tổ và các con, nét nối tự vẽ ra khi trang mở. */
export function ClanTreePreview({ tree }: { tree: Tree }) {
  const byId = new Map(tree.persons.map((p) => [p.id, p]));
  const root = tree.root_id ? byId.get(tree.root_id) : undefined;
  if (!root) return null;
  const spouse = tree.unions
    .filter((u) => u.partner_a_id === root.id || u.partner_b_id === root.id)
    .map((u) => byId.get(u.partner_a_id === root.id ? u.partner_b_id : u.partner_a_id))
    .find(Boolean);
  const children = tree.parent_child
    .filter((e) => e.parent_id === root.id)
    .map((e) => byId.get(e.child_id))
    .filter((p): p is Node => Boolean(p))
    .sort((a, b) => (a.birth_y ?? 9999) - (b.birth_y ?? 9999));
  const shown = children.slice(0, 4);
  const more = children.length - shown.length;

  return (
    <Link href="/tree" className="lift group block rounded-[2rem] border border-line bg-paper-dark p-6 sm:p-8">
      <div className="flex items-center justify-between text-sm text-ink-soft">
        <span>Phả đồ dòng họ</span>
        <span className="flex items-center gap-1.5 font-semibold text-ink transition-colors group-hover:text-son">
          Mở cây <IconArrowRight size={16} />
        </span>
      </div>

      <div className="mt-6 flex flex-col items-center">
        <span className="mb-2 flex items-center gap-2 text-xs font-semibold text-wood">
          <span className="h-px w-6 bg-bronze/60" />
          Thủy tổ
          <span className="h-px w-6 bg-bronze/60" />
        </span>
        <div className="tree-card flex flex-col items-stretch rounded-[14px] sm:flex-row animate-[pop-in_600ms_var(--ease-out)_both]" data-root="true">
          <Mini p={root} seal />
          {spouse && (
            <>
              <span className="mx-4 h-px bg-line sm:mx-0 sm:my-3 sm:h-auto sm:w-px" />
              <Mini p={spouse} />
            </>
          )}
        </div>

        {shown.length > 0 && (
          <>
            {/* Nét nối: xuống – ngang – xuống, vẽ dần theo thứ tự. */}
            <span className="h-6 w-px origin-top animate-[grow-y_360ms_var(--ease-out)_300ms_both] bg-wood/45" />
            <div className="relative w-full">
              <span
                className="absolute top-0 h-px origin-center animate-[grow-x_480ms_var(--ease-out)_620ms_both] bg-wood/45"
                style={{ left: `${50 / shown.length}%`, right: `${50 / shown.length}%` }}
              />
              <ul className="grid" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
                {shown.map((c, i) => (
                  <li key={c.id} className="flex flex-col items-center px-1">
                    <span
                      className="h-6 w-px origin-top bg-wood/45"
                      style={{ animation: `grow-y 320ms var(--ease-out) ${1060 + i * 60}ms both` }}
                    />
                    <div
                      className="tree-card flex w-full max-w-[9.5rem] flex-col items-center rounded-xl px-2 py-3 text-center"
                      style={{ animation: `pop-in 520ms var(--ease-out) ${1180 + i * 80}ms both` }}
                    >
                      <span className="relative">
                        <Avatar url={c.avatar_url} name={c.full_name} gender={c.gender} size={40} />
                        {c.generation ? <span className="seal absolute -right-1 -bottom-1 size-[17px] text-[9.5px]">{c.generation}</span> : null}
                      </span>
                      <span className="mt-2 line-clamp-2 text-sm leading-tight font-semibold">{c.full_name}</span>
                      <span className="mt-1 text-xs text-ink-soft tabular-nums">
                        {c.child_count > 0 ? `${c.child_count} con` : lifespan(c) || "—"}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            {more > 0 && <p className="mt-4 text-sm text-ink-soft">và {more} người con khác</p>}
          </>
        )}
      </div>
    </Link>
  );
}

function Mini({ p, seal = false }: { p: Node; seal?: boolean }) {
  return (
    <span className="flex items-center gap-3 px-4 py-3">
      <span className="relative">
        <Avatar url={p.avatar_url} name={p.full_name} gender={p.gender} size={44} />
        {seal && p.generation ? <span className="seal absolute -right-1 -bottom-1 size-[18px] text-[10px]">{p.generation}</span> : null}
      </span>
      <span className="min-w-0 text-left">
        <span className="block text-[15px] leading-tight font-semibold">{p.full_name}</span>
        <span className="mt-1 flex items-center gap-1 text-xs whitespace-nowrap text-ink-soft tabular-nums">
          {!p.is_living && <IconIncense size={12} className="text-bronze" />}
          {lifespan(p)}
        </span>
      </span>
    </span>
  );
}

import Link from "next/link";

import { Avatar } from "@/components/people/Avatar";
import { Badge } from "@/components/ui/Badge";
import { lifespan, type PersonSummary } from "@/lib/person";

export function PersonRow({ p, extra }: { p: PersonSummary; extra?: React.ReactNode }) {
  return (
    <Link href={`/people/${p.id}`} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 hover:border-bronze">
      <Avatar url={p.avatar_url} name={p.full_name} gender={p.gender} size={44} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {p.full_name}
          {p.nickname && <span className="font-normal text-ink-soft"> ({p.nickname})</span>}
        </p>
        <p className="text-sm text-ink-soft">
          {[p.generation ? `Đời ${p.generation}` : null, lifespan(p) || null].filter(Boolean).join(" · ")}
        </p>
      </div>
      {!p.in_clan && <Badge>Dâu/rể</Badge>}
      {p.is_living === false && <Badge tone="bronze">Đã mất</Badge>}
      {extra}
    </Link>
  );
}

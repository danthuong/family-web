import Link from "next/link";

import { Avatar } from "@/components/people/Avatar";
import { Badge } from "@/components/ui/Badge";
import { personHint, type PersonSummary } from "@/lib/person";

export function PersonRow({ p, extra }: { p: PersonSummary; extra?: React.ReactNode }) {
  return (
    <Link href={`/people/${p.id}`} className="lift flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
      <Avatar url={p.avatar_url} name={p.is_placeholder ? "?" : p.full_name} gender={p.gender} size={44} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug font-semibold">
          <span>
            {p.full_name}
            {p.nickname && <span className="font-normal text-ink-soft"> ({p.nickname})</span>}
          </span>
          {p.is_placeholder && <Badge>Chưa rõ tên</Badge>}
          {(p.namesake_count ?? 0) > 0 && <Badge tone="bronze">Trùng tên</Badge>}
          {!p.in_clan && <Badge>Dâu/rể</Badge>}
        </p>
        <p className="mt-0.5 text-sm text-ink-soft">{personHint(p)}</p>
      </div>
      {extra}
    </Link>
  );
}

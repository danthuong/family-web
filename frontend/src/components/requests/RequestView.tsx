import Link from "next/link";
import ReactMarkdown from "react-markdown";

import { Badge } from "@/components/ui/Badge";

import type { components } from "@/lib/api/schema";
import { displayValue, FIELD_LABELS } from "@/lib/person";
import { categoryLabel, formatEventDate, isCategory } from "@/lib/posts";

export type RequestDetail = components["schemas"]["RequestDetail"];
type P = Record<string, unknown>;

const REL_LABELS: Record<string, string> = {
  root: "là Thủy tổ (người đầu tiên của cây)",
  child_of: "là con của",
  spouse_of: "là vợ/chồng của",
  parent_of: "là cha/mẹ của",
};

function PersonLink({ id, names }: { id: unknown; names: Record<string, string> }) {
  if (typeof id !== "string") return null;
  return (
    <Link href={`/people/${id}`} className="font-semibold text-son hover:underline" target="_blank">
      {names[id] ?? "(người đã xoá)"}
    </Link>
  );
}

/** Nội dung một đề xuất, đọc được cho người không rành kỹ thuật. */
export function RequestView({ r }: { r: RequestDetail }) {
  const names = Object.fromEntries(r.persons.map((p) => [p.id, p.full_name]));
  const payload = r.payload as P;

  if (r.kind === "person_create") {
    const person = (payload.person ?? {}) as P;
    const rel = (payload.relation ?? {}) as P;
    return (
      <div className="flex flex-col gap-4">
        <p>
          Thêm <strong>{String(person.full_name ?? "")}</strong> {REL_LABELS[String(rel.type)] ?? ""}{" "}
          <PersonLink id={rel.person_id} names={names} />
          {rel.other_parent_id ? (
            <>
              {" "}
              và <PersonLink id={rel.other_parent_id} names={names} />
            </>
          ) : null}
          .
        </p>
        <FieldTable data={person} />
      </div>
    );
  }

  if (r.kind === "person_update") {
    return (
      <div className="flex flex-col gap-3">
        <p>
          Sửa thông tin của <PersonLink id={payload.person_id} names={names} />.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-ink-soft">
              <tr className="border-b border-line">
                <th className="py-2 pr-3 font-medium">Trường</th>
                <th className="py-2 pr-3 font-medium">Lúc gửi đề xuất</th>
                <th className="py-2 pr-3 font-medium">Hiện tại</th>
                <th className="py-2 font-medium">Đề xuất mới</th>
              </tr>
            </thead>
            <tbody>
              {r.diff.map((d) => (
                <tr key={d.field} className={`border-b border-line align-top ${d.changed_since ? "bg-amber-50" : ""}`}>
                  <td className="py-2 pr-3 font-medium">{FIELD_LABELS[d.field] ?? d.field}</td>
                  <td className="py-2 pr-3 text-ink-soft line-through decoration-son/40">{displayValue(d.field, d.base)}</td>
                  <td className="py-2 pr-3">
                    {displayValue(d.field, d.current)}
                    {d.changed_since && <p className="text-xs font-semibold text-amber-900">Đã bị người khác sửa sau khi gửi</p>}
                  </td>
                  <td className="py-2 font-semibold text-emerald-900 whitespace-pre-line">{displayValue(d.field, d.proposed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (r.kind === "person_delete") {
    return (
      <p>
        Xoá <PersonLink id={payload.person_id} names={names} /> khỏi gia phả. Lý do: <em>{String(payload.reason ?? "")}</em>
      </p>
    );
  }

  if (r.kind === "person_merge") {
    return (
      <p>
        Gộp hồ sơ <PersonLink id={payload.remove_id} names={names} /> vào <PersonLink id={payload.keep_id} names={names} /> (giữ lại hồ sơ
        sau). Lý do: <em>{String(payload.reason ?? "")}</em>
      </p>
    );
  }

  if (r.kind === "relation_create" || r.kind === "relation_delete") {
    const rel = (payload.relation ?? {}) as P;
    const verb = r.kind === "relation_create" ? "Nối quan hệ" : "Gỡ quan hệ";
    return rel.type === "parent_child" ? (
      <p>
        {verb}: <PersonLink id={rel.parent_id} names={names} /> là cha/mẹ của <PersonLink id={rel.child_id} names={names} />
        {rel.kind && rel.kind !== "biological" ? ` (${rel.kind === "adopted" ? "con nuôi" : "con riêng"})` : ""}.
      </p>
    ) : (
      <p>
        {verb} vợ chồng: <PersonLink id={rel.partner_a_id} names={names} /> và <PersonLink id={rel.partner_b_id} names={names} />.
      </p>
    );
  }

  if (r.kind === "post_create") {
    return (
      <div className="flex flex-col gap-3">
        <p>
          Đăng bản tin <Badge tone="neutral">{isCategory(payload.category) ? categoryLabel(payload.category) : String(payload.category)}</Badge>
        </p>
        <div className="rounded-2xl border border-line bg-paper p-5">
          <p className="text-2xl font-extrabold tracking-tight">{String(payload.title ?? "")}</p>
          {typeof payload.excerpt === "string" && payload.excerpt && <p className="mt-2 text-ink-soft">{payload.excerpt}</p>}
          {(typeof payload.event_date === "string" || typeof payload.event_place === "string") && (
            <p className="mt-3 text-sm text-ink-soft">
              {typeof payload.event_date === "string" && formatEventDate(payload.event_date)}
              {typeof payload.event_place === "string" && payload.event_place ? ` · ${payload.event_place}` : ""}
            </p>
          )}
          {typeof payload.body_md === "string" && payload.body_md.trim() && (
            <div className="prose-giapha mt-4 border-t border-line pt-2">
              <ReactMarkdown skipHtml>{payload.body_md}</ReactMarkdown>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <pre className="overflow-x-auto rounded-lg bg-paper p-3 text-xs">{JSON.stringify(payload, null, 2)}</pre>;
}

function FieldTable({ data }: { data: P }) {
  const rows = Object.entries(data).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0) && v !== false);
  return (
    <dl className="grid gap-x-6 gap-y-2 rounded-lg bg-paper p-4 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className={k === "bio_md" || k === "descriptions" || k === "education" ? "sm:col-span-2" : ""}>
          <dt className="text-sm text-ink-soft">{FIELD_LABELS[k] ?? k}</dt>
          <dd className="font-medium whitespace-pre-line break-words">{displayValue(k, v)}</dd>
        </div>
      ))}
    </dl>
  );
}

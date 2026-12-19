import Link from "next/link";
import ReactMarkdown from "react-markdown";

import { Badge } from "@/components/ui/Badge";

import { MediaGallery } from "@/components/media/MediaGallery";
import type { components } from "@/lib/api/schema";
import { serverApi } from "@/lib/api/server";
import type { MediaOut } from "@/lib/media";
import { displayValue, FIELD_LABELS } from "@/lib/person";
import { categoryLabel, formatEventDate, isCategory } from "@/lib/posts";

export type RequestDetail = components["schemas"]["RequestDetail"];
type P = Record<string, unknown>;

const REL_LABELS: Record<string, string> = {
  root: "là Thủy tổ (người đầu tiên của cây)",
  child_of: "là con của",
  spouse_of: "là vợ/chồng của",
  parent_of: "là cha/mẹ của",
  descendant_of: "là cháu/chắt của",
  unattached: "— chưa rõ nối vào nhánh nào",
};
const GAP_WORD: Record<number, string> = { 2: "cháu", 3: "chắt", 4: "chút", 5: "chít" };

function PersonLink({ id, names }: { id: unknown; names: Record<string, string> }) {
  if (typeof id !== "string") return null;
  return (
    <Link href={`/people/${id}`} className="font-semibold text-son hover:underline" target="_blank">
      {names[id] ?? "(người đã xoá)"}
    </Link>
  );
}

/** Ảnh đại diện hiện thành ảnh nhỏ thay vì mã. */
function showValue(field: string, value: unknown) {
  if (field === "avatar_media_id" && typeof value === "string") {
    // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn
    return <img src={`/api/media/${value}/thumb`} alt="Ảnh đại diện" className="size-16 rounded-full object-cover" />;
  }
  return displayValue(field, value);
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
          Thêm <strong>{String(person.full_name ?? "")}</strong>{" "}
          {rel.type === "descendant_of" && typeof rel.gap === "number"
            ? `là ${GAP_WORD[rel.gap] ?? `hậu duệ cách ${rel.gap} đời`} của`
            : (REL_LABELS[String(rel.type)] ?? "")}{" "}
          <PersonLink id={rel.person_id} names={names} />
          {rel.other_parent_id ? (
            <>
              {" "}
              và <PersonLink id={rel.other_parent_id} names={names} />
            </>
          ) : null}
          .
        </p>
        {rel.type === "descendant_of" && typeof rel.gap === "number" && (
          <p className="text-sm text-ink-soft">
            {rel.gap - 1} đời ở giữa sẽ được tạo là người “Chưa rõ tên”
            {rel.placeholder_gender === "male" ? " (con trai)" : rel.placeholder_gender === "female" ? " (con gái)" : ""}.
          </p>
        )}
        {payload.link_me ? <p className="text-sm text-ink-soft">Người gửi cho biết đây là chính mình — duyệt xong sẽ gắn vào tài khoản của họ.</p> : null}
        <FieldTable data={person} />
      </div>
    );
  }

  if (r.kind === "account_link") {
    return (
      <p>
        <strong>{r.submitted_by_name}</strong> cho biết mình là <PersonLink id={payload.person_id} names={names} /> trong cây và xin gắn hồ sơ
        này vào tài khoản.
      </p>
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
                <tr key={d.field} className={`border-b border-line align-top ${d.changed_since ? "bg-amber-50 dark:bg-amber-950/40" : ""}`}>
                  <td className="py-2 pr-3 font-medium">{FIELD_LABELS[d.field] ?? d.field}</td>
                  <td className="py-2 pr-3 text-ink-soft line-through decoration-son/40">{showValue(d.field, d.base)}</td>
                  <td className="py-2 pr-3">
                    {showValue(d.field, d.current)}
                    {d.changed_since && <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">Đã bị người khác sửa sau khi gửi</p>}
                  </td>
                  <td className="py-2 font-semibold text-emerald-900 whitespace-pre-line dark:text-emerald-300">{showValue(d.field, d.proposed)}</td>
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

  if (r.kind === "media_upload") {
    const items = (Array.isArray(payload.items) ? payload.items : []) as { media_id: string; caption?: string | null }[];
    const people = (Array.isArray(payload.person_ids) ? payload.person_ids : []) as string[];
    return (
      <div className="flex flex-col gap-4">
        <p>
          Đưa {items.length} ảnh/tài liệu vào thư viện
          {typeof payload.taken_y === "number" ? `, chụp năm ${payload.taken_y}` : ""}.
        </p>
        {people.length > 0 && (
          <p>
            Trong ảnh:{" "}
            {people.map((id, i) => (
              <span key={id}>
                {i > 0 && ", "}
                <PersonLink id={id} names={names} />
              </span>
            ))}
          </p>
        )}
        {typeof payload.avatar_for === "string" && (
          <p>
            Dùng ảnh đầu tiên làm <strong>ảnh đại diện</strong> của <PersonLink id={payload.avatar_for} names={names} />.
          </p>
        )}
        <RequestMedia ids={items.map((i) => i.media_id)} captions={Object.fromEntries(items.map((i) => [i.media_id, i.caption ?? null]))} />
      </div>
    );
  }

  if (r.kind === "post_create") {
    const cover = typeof payload.cover_media_id === "string" ? payload.cover_media_id : null;
    const attached = (Array.isArray(payload.media_ids) ? payload.media_ids : []) as string[];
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
        {cover && (
          <div>
            <p className="mb-2 text-sm font-semibold text-ink-soft">Ảnh bìa</p>
            <RequestMedia ids={[cover]} />
          </div>
        )}
        {attached.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold text-ink-soft">Đính kèm ({attached.length})</p>
            <RequestMedia ids={attached} />
          </div>
        )}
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

/** Ảnh trong đề xuất: người gửi và ban quản trị xem được kể cả khi chưa duyệt. */
async function RequestMedia({ ids, captions = {} }: { ids: string[]; captions?: Record<string, string | null> }) {
  const api = await serverApi();
  const found = await Promise.all(ids.map((id) => api.GET("/api/media/{media_id}", { params: { path: { media_id: id } } })));
  const items: MediaOut[] = found.flatMap((res) => (res.data ? [res.data] : [])).map((m) => ({ ...m, caption: captions[m.id] ?? m.caption }));
  const missing = ids.length - items.length;
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 && <MediaGallery items={items} linkDetails={false} />}
      {missing > 0 && <p className="text-sm text-danger">{missing} file không còn (đã bị gỡ hoặc hết hạn).</p>}
    </div>
  );
}

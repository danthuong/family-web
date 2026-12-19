import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";

import { Avatar } from "@/components/people/Avatar";
import { PersonRow } from "@/components/people/PersonRow";
import { MediaGallery } from "@/components/media/MediaGallery";
import { DeletePerson, LinkExisting, MergePerson, RemoveRelation } from "@/components/people/ProfileActions";
import { Badge } from "@/components/ui/Badge";
import { serverApi } from "@/lib/api/server";
import { formatDate } from "@/lib/format";
import { EDUCATION_LABELS, GENDER_LABELS, lifespan, partialDate } from "@/lib/person";
import { requireMember } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PersonPage({ params }: PageProps<"/people/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  const api = await serverApi();
  const [{ data: p }, { data: rel }, { data: album }] = await Promise.all([
    api.GET("/api/people/{person_id}", { params: { path: { person_id: id } } }),
    api.GET("/api/people/{person_id}/relatives", { params: { path: { person_id: id } } }),
    api.GET("/api/media", { params: { query: { person_id: id, limit: 12 } } }),
  ]);
  if (!p || !rel) notFound();

  const birth = partialDate(p.birth_d, p.birth_m, p.birth_y, p.birth_lunar, p.birth_approx);
  const death = partialDate(p.death_d, p.death_m, p.death_y, p.death_lunar, p.death_approx);
  const memorial = p.memorial_lunar
    ? `${p.memorial_lunar} âm lịch${p.memorial_derived ? " (tính từ ngày mất)" : ""}${
        p.next_memorial ? ` — năm nay: ${formatDate(p.next_memorial)}` : ""
      }`
    : p.memorial_lunar_m
      ? `Tháng ${p.memorial_lunar_m} âm lịch`
      : null;
  const facts: [string, string | null | undefined][] = [
    ["Giới tính", GENDER_LABELS[p.gender]],
    ["Đời thứ", p.generation ? String(p.generation) : null],
    ["Con thứ", p.birth_order ? String(p.birth_order) : null],
    ["Tên húy", p.taboo_name],
    ["Tên khác", p.alt_names.join(", ") || null],
    [p.birth_m ? "Ngày sinh" : "Năm sinh", birth],
    ["Nơi sinh", p.birth_place],
    [p.death_m ? "Ngày mất" : "Năm mất", death],
    ["Ngày giỗ", memorial],
    ["Nơi an táng", p.burial_place],
    ["Quê quán", p.hometown],
    ["Nơi ở", p.residence],
    ["Nghề nghiệp", p.occupation],
    ["Điện thoại", p.phone],
    ["Email", p.email],
    ["Địa chỉ", p.address],
  ];
  const relatedIds = [
    ...rel.parents.map((x) => x.person.id),
    ...rel.spouses.map((x) => x.person.id),
    ...rel.children.map((x) => x.person.id),
  ];
  const spouseName = Object.fromEntries(rel.spouses.map((s) => [s.person.id, s.person.full_name]));
  const verb = isAdmin ? "Thêm" : "Đề xuất thêm";

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-6 rounded-[20px] border border-line bg-surface p-6 sm:flex-row sm:items-center sm:gap-8 sm:p-8">
        <div className="relative shrink-0 self-start sm:self-center">
          <Avatar url={p.avatar_url} name={p.full_name} gender={p.gender} size={120} />
          {p.in_clan && p.generation ? (
            <span className="seal absolute -right-1 -bottom-1 size-9 text-base" title={`Đời ${p.generation}`}>
              {p.generation}
            </span>
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-4xl leading-tight font-extrabold tracking-tight text-ink sm:text-5xl">{p.full_name}</h1>
          <p className="mt-2 text-lg text-ink-soft">
            {[p.nickname ? `Thường gọi ${p.nickname}` : null, p.generation ? `Đời thứ ${p.generation}` : null, lifespan(p) || null, p.descendant_count ? `${p.descendant_count} hậu duệ` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {(!p.in_clan || !p.is_living || p.linked_user_name) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!p.in_clan && <Badge>Dâu/rể</Badge>}
              {!p.is_living && <Badge tone="bronze">Đã mất</Badge>}
              {p.linked_user_name && <span className="text-sm text-ink-soft">Tài khoản: {p.linked_user_name}</span>}
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href={`/people/${p.id}/edit`} className="press rounded-full bg-son px-5 py-2.5 font-semibold text-on-son transition-colors hover:bg-son-dark">
              {isAdmin ? "Sửa thông tin" : "Đề xuất sửa"}
            </Link>
            <Link href={`/tree?root=${p.id}`} className="press rounded-full border border-line px-5 py-2.5 font-semibold transition-colors hover:bg-paper-dark">
              Xem trên cây
            </Link>
            {me.person_id && me.person_id !== p.id && (
              <Link href={`/relationship?a=${me.person_id}&b=${p.id}`} className="press rounded-full border border-line px-5 py-2.5 font-semibold transition-colors hover:bg-paper-dark">
                Quan hệ với tôi
              </Link>
            )}
            <Link href={`/tree/print?root=${p.id}`} className="press rounded-full border border-line px-5 py-2.5 font-semibold transition-colors hover:bg-paper-dark">
              In phả ký nhánh này
            </Link>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          <Section title="Thông tin">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {facts
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-sm text-ink-soft">{k}</dt>
                    <dd className="font-medium break-words">{v}</dd>
                  </div>
                ))}
            </dl>
          </Section>

          {p.education.length > 0 && (
            <Section title="Học vấn">
              <ul className="flex flex-col gap-3">
                {p.education.map((e, i) => (
                  <li key={i} className="border-l-2 border-bronze pl-3">
                    <p className="font-semibold">
                      {EDUCATION_LABELS[e.level]}
                      {e.school ? ` — ${e.school}` : ""}
                    </p>
                    <p className="text-sm text-ink-soft">
                      {[e.major, e.from_y || e.to_y ? `${e.from_y ?? "?"}–${e.to_y ?? "nay"}` : null, e.note].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {p.descriptions.length > 0 && (
            <Section title="Mô tả">
              <ul className="flex flex-col gap-2">
                {p.descriptions.map((d, i) => (
                  <li key={i}>
                    {d.label && <span className="font-semibold">{d.label}: </span>}
                    <span className="whitespace-pre-line">{d.content}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {p.bio_md && (
            <Section title="Tiểu sử">
              <div className="prose-giapha">
                <ReactMarkdown skipHtml>{p.bio_md}</ReactMarkdown>
              </div>
            </Section>
          )}

          <Section title={`Ảnh & tư liệu${album?.total ? ` (${album.total})` : ""}`}>
            {album && album.items.length > 0 ? (
              <MediaGallery items={album.items} />
            ) : (
              <p className="text-ink-soft">Chưa có ảnh nào của {p.full_name}.</p>
            )}
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <AddLink href={`/media/new?person=${p.id}`}>{isAdmin ? "Thêm ảnh" : "Gửi ảnh"}</AddLink>
              {album && album.total > album.items.length && (
                <Link href={`/media?person=${p.id}`} className="text-sm font-semibold text-son hover:underline">
                  Xem tất cả {album.total} ảnh →
                </Link>
              )}
            </div>
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Cha mẹ">
            {rel.parents.map((x) => (
              <Rel key={x.person.id}>
                <PersonRow p={x.person} extra={x.kind !== "biological" ? <Badge>{x.kind === "adopted" ? "Nuôi" : "Kế"}</Badge> : null} />
                <RemoveRelation isAdmin={isAdmin} label={`Gỡ quan hệ cha/mẹ–con giữa ${x.person.full_name} và ${p.full_name}?`} relation={{ type: "parent_child", parent_id: x.person.id, child_id: p.id }} />
              </Rel>
            ))}
            {rel.parents.length < 2 && <AddLink href={`/people/new?type=parent_of&person=${p.id}`}>{verb} cha/mẹ</AddLink>}
          </Section>

          <Section title="Vợ/chồng">
            {rel.spouses.map((x) => (
              <Rel key={x.union_id}>
                <PersonRow
                  p={x.person}
                  extra={
                    <>
                      {x.ordinal && rel.spouses.length > 1 ? <Badge>Thứ {x.ordinal}</Badge> : null}
                      {x.status !== "married" ? <Badge>{x.status === "divorced" ? "Đã ly hôn" : x.status === "widowed" ? "Goá" : x.status}</Badge> : null}
                    </>
                  }
                />
                <RemoveRelation isAdmin={isAdmin} label={`Gỡ quan hệ vợ chồng giữa ${p.full_name} và ${x.person.full_name}?`} relation={{ type: "union", partner_a_id: p.id, partner_b_id: x.person.id }} />
              </Rel>
            ))}
            <AddLink href={`/people/new?type=spouse_of&person=${p.id}`}>{verb} vợ/chồng</AddLink>
          </Section>

          <Section title={`Con (${rel.children.length})`}>
            {rel.children.map((x) => (
              <Rel key={x.person.id}>
                <PersonRow
                  p={x.person}
                  extra={
                    x.other_parent_id && rel.spouses.length > 1 ? (
                      <span className="hidden text-xs text-ink-soft sm:inline">với {spouseName[x.other_parent_id] ?? "?"}</span>
                    ) : null
                  }
                />
                <RemoveRelation isAdmin={isAdmin} label={`Gỡ ${x.person.full_name} khỏi danh sách con của ${p.full_name}?`} relation={{ type: "parent_child", parent_id: p.id, child_id: x.person.id }} />
              </Rel>
            ))}
            <AddLink href={`/people/new?type=child_of&person=${p.id}`}>{verb} con</AddLink>
          </Section>

          {rel.siblings.length > 0 && (
            <Section title="Anh chị em">
              {rel.siblings.map((s) => (
                <PersonRow key={s.id} p={s} />
              ))}
            </Section>
          )}

          <div className="flex flex-col gap-3">
            <LinkExisting person={p} isAdmin={isAdmin} excludeIds={relatedIds} />
            <MergePerson person={p} isAdmin={isAdmin} />
            <DeletePerson person={p} isAdmin={isAdmin} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-5 sm:p-6">
      <h2 className="tracking-tight text-xl font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Rel({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 [&>a]:min-w-0 [&>a]:flex-[1_1_14rem]">{children}</div>;
}

function AddLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="press rounded-xl border border-dashed border-line px-4 py-2.5 text-center font-medium text-son transition-colors hover:border-son hover:bg-paper">
      + {children}
    </Link>
  );
}

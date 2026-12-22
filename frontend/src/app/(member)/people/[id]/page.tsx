import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";

import { Avatar } from "@/components/people/Avatar";
import { PersonRow } from "@/components/people/PersonRow";
import { MediaGallery } from "@/components/media/MediaGallery";
import { ClaimProfile, DeletePerson, LinkExisting, MergePerson, RemoveRelation } from "@/components/people/ProfileActions";
import { Alert } from "@/components/ui/Alert";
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
  const editHref = (section: string) => `/people/${p.id}/edit#${section}`;
  const editLabel = p.is_placeholder ? "Bổ sung" : isAdmin ? "Sửa" : "Đề xuất sửa";
  // Trường chưa nhập: không hiện ô trống, nhưng liệt kê để ai biết thì bổ sung.
  const wanted: [string, unknown][] = [
    ["năm sinh", p.birth_y],
    ["nơi sinh", p.birth_place],
    ["quê quán", p.hometown],
    ["nghề nghiệp", p.occupation],
    ...(p.in_clan ? ([["con thứ mấy", p.birth_order]] as [string, unknown][]) : []),
    ...(p.is_living
      ? ([["nơi ở", p.residence], ["điện thoại", p.phone], ["địa chỉ", p.address]] as [string, unknown][])
      : ([["năm mất", p.death_y], ["nơi an táng", p.burial_place]] as [string, unknown][])),
  ];
  const missing = wanted.filter(([, val]) => val == null || val === "").map(([k]) => k);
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
  const photoHref = `/media/new?person=${p.id}`;
  // Các mục chưa có gì gom vào một thẻ: vẫn thấy để bổ sung, nhưng không thành dãy ô trống.
  const empty = [
    p.education.length === 0 && { title: "Học vấn", hint: "Trường, bậc học, chuyên ngành", href: editHref("hoc-van") },
    p.descriptions.length === 0 && { title: "Mô tả", hint: "Công tác, thành tích, chức vụ", href: editHref("mo-ta") },
    !p.bio_md && { title: "Tiểu sử", hint: "Câu chuyện, kỷ niệm về người này", href: editHref("tieu-su") },
    !album?.items.length && { title: "Ảnh & tư liệu", hint: "Ảnh chân dung, giấy tờ cũ", href: photoHref },
  ].filter((e) => e !== false);
  const verb = isAdmin ? "Thêm" : "Đề xuất thêm";

  return (
    <div className="flex flex-col gap-6">
      {(p.pending_count ?? 0) > 0 && (
        <Alert kind="info">
          Đang có {p.pending_count} đề xuất chờ duyệt cho hồ sơ này
          {isAdmin ? (
            <>
              {" "}—{" "}
              <Link href="/admin/requests" className="font-semibold text-son underline">
                xem hàng chờ
              </Link>
            </>
          ) : (
            " — ban quản trị sẽ xem xét. Bạn vẫn có thể đề xuất thêm nếu biết thông tin khác."
          )}
        </Alert>
      )}
      {p.is_placeholder && (
        <Alert kind="info">
          <strong>Người chưa rõ tên.</strong> Hồ sơ này được tạo để giữ đúng số đời giữa{" "}
          {rel.parents[0] ? rel.parents[0].person.full_name : "đời trên"} và{" "}
          {rel.children.map((c) => c.person.full_name).join(", ") || "đời dưới"}. Nếu bạn biết người này là ai, hãy{" "}
          <Link href={`/people/${p.id}/edit`} className="font-semibold text-son underline">
            bổ sung thông tin
          </Link>
          .
        </Alert>
      )}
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
          {(!p.in_clan || !p.is_living || p.linked_user_name || p.is_placeholder) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {p.is_placeholder && <Badge>Chưa rõ tên</Badge>}
              {!p.in_clan && <Badge>Dâu/rể</Badge>}
              {!p.is_living && <Badge tone="bronze">Đã mất</Badge>}
              {p.linked_user_name && <span className="text-sm text-ink-soft">Tài khoản: {p.linked_user_name}</span>}
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href={`/people/${p.id}/edit`} className="press rounded-full bg-son px-4 py-2.5 font-semibold text-on-son transition-colors sm:px-5 hover:bg-son-dark">
              {p.is_placeholder ? "Bổ sung thông tin" : isAdmin ? "Sửa thông tin" : "Đề xuất sửa"}
            </Link>
            {!me.person_id && !p.linked_user_name && !p.is_placeholder && <ClaimProfile person={p} isAdmin={isAdmin} />}
            <Link href={`/tree?root=${p.id}`} className="press rounded-full border border-line px-4 py-2.5 font-semibold transition-colors sm:px-5 hover:bg-paper-dark">
              Xem trên cây
            </Link>
            {me.person_id && me.person_id !== p.id && (
              <Link href={`/relationship?a=${me.person_id}&b=${p.id}`} className="press rounded-full border border-line px-4 py-2.5 font-semibold transition-colors sm:px-5 hover:bg-paper-dark">
                Quan hệ với tôi
              </Link>
            )}
            <Link href={`/tree/print?root=${p.id}`} className="press rounded-full border border-line px-4 py-2.5 font-semibold transition-colors sm:px-5 hover:bg-paper-dark">
              In gia phả nhánh này
            </Link>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          <Section title="Thông tin" action={{ href: editHref("co-ban"), label: editLabel }}>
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
            {missing.length > 0 && (
              <p className="border-t border-line pt-3 text-sm text-ink-soft">
                Chưa có {missing.join(", ")}.{" "}
                <Link href={editHref("co-ban")} className="font-semibold text-son hover:underline">
                  {isAdmin ? "Bổ sung" : "Đề xuất bổ sung"}
                </Link>
              </p>
            )}
          </Section>

          {p.education.length > 0 && (
            <Section title="Học vấn" action={{ href: editHref("hoc-van"), label: editLabel }}>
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
            <Section title="Mô tả" action={{ href: editHref("mo-ta"), label: editLabel }}>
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
            <Section title="Tiểu sử" action={{ href: editHref("tieu-su"), label: editLabel }}>
              <div className="prose-giapha">
                <ReactMarkdown skipHtml>{p.bio_md}</ReactMarkdown>
              </div>
            </Section>
          )}

          {album && album.items.length > 0 && (
            <Section title={`Ảnh & tư liệu (${album.total})`}>
              <MediaGallery items={album.items} />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <AddLink href={photoHref}>{isAdmin ? "Thêm ảnh" : "Gửi ảnh"}</AddLink>
                {album.total > album.items.length && (
                  <Link href={`/media?person=${p.id}`} className="text-sm font-semibold text-son hover:underline">
                    Xem tất cả {album.total} ảnh →
                  </Link>
                )}
              </div>
            </Section>
          )}

          {empty.length > 0 && (
            <Section title="Còn thiếu">
              <p className="text-ink-soft">Bạn biết gì về {p.full_name}? Mỗi chút thông tin đều quý.</p>
              <ul className="divide-y divide-line">
                {empty.map((e) => (
                  <li key={e.title}>
                    <Link href={e.href} className="group flex items-center justify-between gap-4 py-3.5">
                      <span>
                        <span className="block font-semibold group-hover:underline group-hover:underline-offset-4">{e.title}</span>
                        <span className="block text-sm text-ink-soft">{e.hint}</span>
                      </span>
                      <span className="shrink-0 font-semibold text-son">+ {isAdmin ? "Thêm" : "Đề xuất"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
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
            <AddLink href={`/people/new?type=descendant_of&person=${p.id}`}>{verb} cháu/chắt (chưa rõ đời ở giữa)</AddLink>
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

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="tracking-tight text-xl font-bold text-ink">{title}</h2>
        {action && (
          <Link href={action.href} className="shrink-0 text-sm font-semibold text-son hover:underline">
            {action.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Rel({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 [&>a]:min-w-0 [&>a]:flex-[1_1_14rem]">{children}</div>;
}

function AddLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="press rounded-xl border border-dashed border-line px-4 py-2.5 text-center font-medium text-ink transition-colors hover:border-son hover:text-son">
      <span className="text-son">+</span> {children}
    </Link>
  );
}

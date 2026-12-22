import Link from "next/link";
import { notFound } from "next/navigation";

import { AddPersonChooser } from "@/components/people/AddPersonChooser";
import { PersonForm, type RelationType } from "@/components/people/PersonForm";
import { Alert } from "@/components/ui/Alert";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const TYPES = ["root", "child_of", "spouse_of", "parent_of", "descendant_of", "unattached"] as const;
type T = (typeof TYPES)[number] & RelationType;
const NO_ANCHOR: readonly string[] = ["root", "unattached"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewPersonPage({ searchParams }: PageProps<"/people/new">) {
  const sp = await searchParams;
  const me = await requireMember();
  const api = await serverApi();

  // Sửa & gửi lại một đề xuất thêm người đã bị từ chối: lấy lại nội dung cũ.
  const fromId = typeof sp.from === "string" && UUID.test(sp.from) ? sp.from : null;
  let resubmit = null;
  let fromType: string | null = null;
  let fromPerson: string | null = null;
  if (fromId) {
    const { data: old } = await api.GET("/api/requests/{request_id}", { params: { path: { request_id: fromId } } });
    if (!old || old.kind !== "person_create" || !["rejected", "withdrawn"].includes(old.status)) notFound();
    const payload = old.payload as { person: Record<string, unknown>; relation: Record<string, unknown>; link_me?: boolean };
    fromType = String(payload.relation.type);
    fromPerson = (payload.relation.person_id as string | null) ?? null;
    resubmit = {
      id: old.id,
      person: payload.person,
      relation: payload.relation as { gap?: number; placeholder_gender?: string; other_parent_id?: string },
      linkMe: payload.link_me,
      note: old.review_note,
    };
  }

  const rawType = fromType ?? String(sp.type);
  const type = (TYPES as readonly string[]).includes(rawType) ? (rawType as T) : null;
  const personId = fromPerson ?? (typeof sp.person === "string" && UUID.test(sp.person) ? sp.person : null);

  if (!type || (!NO_ANCHOR.includes(type) && !personId)) {
    const { data: clan } = await api.GET("/api/clan");
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">{me.role === "admin" ? "Thêm người" : "Đề xuất thêm người"}</h1>
        <AddPersonChooser hasFounder={Boolean(clan?.founder_id)} verb={me.role === "admin" ? "Thêm" : "Đề xuất"} />
      </div>
    );
  }

  let anchor = null;
  let spouses: Awaited<ReturnType<typeof loadSpouses>> = [];
  if (type === "root") {
    const { data: clan } = await api.GET("/api/clan");
    if (clan?.founder_id) {
      return (
        <Alert kind="info">
          Cây đã có Thủy tổ. Muốn thêm đời trên, hãy mở{" "}
          <Link href={`/people/${clan.founder_id}`} className="font-medium text-son underline">
            hồ sơ Thủy tổ
          </Link>{" "}
          và chọn “Thêm cha/mẹ”.
        </Alert>
      );
    }
  } else if (personId && type !== "unattached") {
    const { data } = await api.GET("/api/people/{person_id}", { params: { path: { person_id: personId } } });
    if (!data) notFound();
    anchor = data;
    if (type === "child_of") spouses = await loadSpouses(personId);
  }

  async function loadSpouses(id: string) {
    const { data } = await api.GET("/api/people/{person_id}/relatives", { params: { path: { person_id: id } } });
    return (data?.spouses ?? []).map((s) => s.person);
  }

  const title = {
    root: "Thêm Thủy tổ",
    child_of: "Thêm con",
    spouse_of: "Thêm vợ/chồng",
    parent_of: "Thêm cha/mẹ",
    descendant_of: "Thêm cháu/chắt",
    unattached: "Thêm người chưa rõ nhánh",
  }[type];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">
        {title}
        {anchor ? ` — ${anchor.full_name}` : ""}
      </h1>
      {resubmit && (
        <Alert kind="info">
          Bạn đang sửa và gửi lại một đề xuất đã bị từ chối.
          {resubmit.note && (
            <>
              {" "}Nhận xét của ban quản trị: <strong>“{resubmit.note}”</strong>
            </>
          )}
        </Alert>
      )}
      <PersonForm
        isAdmin={me.role === "admin"}
        relation={type}
        anchor={anchor}
        spouses={spouses}
        canLinkMe={!me.person_id}
        resubmit={resubmit}
      />
    </div>
  );
}

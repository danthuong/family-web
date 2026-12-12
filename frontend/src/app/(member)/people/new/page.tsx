import Link from "next/link";
import { notFound } from "next/navigation";

import { PersonForm } from "@/components/people/PersonForm";
import { Alert } from "@/components/ui/Alert";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const TYPES = ["root", "child_of", "spouse_of", "parent_of"] as const;
type T = (typeof TYPES)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewPersonPage({ searchParams }: PageProps<"/people/new">) {
  const sp = await searchParams;
  const type = (TYPES as readonly string[]).includes(String(sp.type)) ? (sp.type as T) : null;
  const personId = typeof sp.person === "string" && UUID.test(sp.person) ? sp.person : null;
  const me = await requireMember();
  const api = await serverApi();

  if (!type || (type !== "root" && !personId)) {
    return (
      <Alert kind="info">
        Để thêm người, hãy mở hồ sơ một người đã có rồi chọn “Thêm con / vợ chồng / cha mẹ”.{" "}
        <Link href="/people" className="font-medium text-son underline">
          Tìm người
        </Link>
      </Alert>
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
  } else if (personId) {
    const { data } = await api.GET("/api/people/{person_id}", { params: { path: { person_id: personId } } });
    if (!data) notFound();
    anchor = data;
    if (type === "child_of") spouses = await loadSpouses(personId);
  }

  async function loadSpouses(id: string) {
    const { data } = await api.GET("/api/people/{person_id}/relatives", { params: { path: { person_id: id } } });
    return (data?.spouses ?? []).map((s) => s.person);
  }

  const title = { root: "Thêm Thủy tổ", child_of: "Thêm con", spouse_of: "Thêm vợ/chồng", parent_of: "Thêm cha/mẹ" }[type];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="font-serif text-3xl font-semibold text-son">
        {title}
        {anchor ? ` — ${anchor.full_name}` : ""}
      </h1>
      <PersonForm isAdmin={me.role === "admin"} relation={type} anchor={anchor} spouses={spouses} />
    </div>
  );
}

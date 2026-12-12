import { notFound } from "next/navigation";

import { PersonForm } from "@/components/people/PersonForm";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditPersonPage({ params }: PageProps<"/people/[id]/edit">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const me = await requireMember();
  const api = await serverApi();
  const { data: person } = await api.GET("/api/people/{person_id}", { params: { path: { person_id: id } } });
  if (!person) notFound();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="tracking-tight text-3xl font-bold text-ink">
        {me.role === "admin" ? "Sửa thông tin" : "Đề xuất sửa"} — {person.full_name}
      </h1>
      <PersonForm isAdmin={me.role === "admin"} person={person} />
    </div>
  );
}

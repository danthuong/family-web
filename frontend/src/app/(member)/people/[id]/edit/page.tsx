import { notFound } from "next/navigation";

import { PersonForm } from "@/components/people/PersonForm";
import { Alert } from "@/components/ui/Alert";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditPersonPage({ params, searchParams }: PageProps<"/people/[id]/edit">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const me = await requireMember();
  const api = await serverApi();
  const { data: person } = await api.GET("/api/people/{person_id}", { params: { path: { person_id: id } } });
  if (!person) notFound();

  // Sửa & gửi lại đề xuất sửa thông tin đã bị từ chối.
  const fromId = typeof sp.from === "string" && UUID.test(sp.from) ? sp.from : null;
  let resubmit = null;
  let note: string | null | undefined = null;
  if (fromId) {
    const { data: old } = await api.GET("/api/requests/{request_id}", { params: { path: { request_id: fromId } } });
    const payload = old?.payload as { person_id?: string; changes?: Record<string, unknown> } | undefined;
    if (!old || old.kind !== "person_update" || payload?.person_id !== id || !["rejected", "withdrawn"].includes(old.status)) notFound();
    resubmit = { id: old.id, person: payload.changes ?? {} };
    note = old.review_note;
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">
        {person.is_placeholder
          ? "Bổ sung thông tin người chưa rõ tên"
          : `${me.role === "admin" ? "Sửa thông tin" : "Đề xuất sửa"} — ${person.full_name}`}
      </h1>
      {person.is_placeholder && (
        <Alert kind="info">
          Đây là người “Chưa rõ tên” được tạo để giữ đúng số đời. Hãy điền họ tên và những gì bạn biết.
        </Alert>
      )}
      {resubmit && (
        <Alert kind="info">
          Bạn đang sửa và gửi lại một đề xuất đã bị từ chối.
          {note && (
            <>
              {" "}Nhận xét của ban quản trị: <strong>“{note}”</strong>
            </>
          )}
        </Alert>
      )}
      <PersonForm isAdmin={me.role === "admin"} person={person} resubmit={resubmit} />
    </div>
  );
}

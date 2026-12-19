import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { PostForm } from "@/components/news/PostForm";
import { Alert } from "@/components/ui/Alert";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata: Metadata = { title: "Bản tin mới" };

export default async function NewPostPage({ searchParams }: PageProps<"/news/new">) {
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  const sp = await searchParams;
  const fromId = typeof sp.from === "string" && UUID.test(sp.from) ? sp.from : null;
  let resubmit = null;
  let note: string | null | undefined = null;
  if (fromId) {
    const api = await serverApi();
    const { data: old } = await api.GET("/api/requests/{request_id}", { params: { path: { request_id: fromId } } });
    if (!old || old.kind !== "post_create" || !["rejected", "withdrawn"].includes(old.status)) notFound();
    resubmit = { id: old.id, payload: old.payload };
    note = old.review_note;
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 pt-6">
      <h1 className="text-5xl font-extrabold tracking-[-0.04em]">{isAdmin ? "Đăng bản tin" : "Gửi bản tin"}</h1>
      {resubmit && (
        <Alert kind="info">
          Bạn đang sửa và gửi lại một bản tin đã bị từ chối. Ảnh đính kèm lần trước đã được gỡ — hãy tải lại nếu cần.
          {note && (
            <>
              {" "}Nhận xét của ban quản trị: <strong>“{note}”</strong>
            </>
          )}
        </Alert>
      )}
      <PostForm isAdmin={isAdmin} resubmit={resubmit} />
    </div>
  );
}

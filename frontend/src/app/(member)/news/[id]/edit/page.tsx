import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PostForm } from "@/components/news/PostForm";
import { serverApi } from "@/lib/api/server";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Sửa bản tin" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditPostPage({ params }: PageProps<"/news/[id]/edit">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  await requireAdmin();
  const api = await serverApi();
  const { data: post } = await api.GET("/api/admin/posts/{post_id}", { params: { path: { post_id: id } } });
  if (!post) notFound();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 pt-6">
      <h1 className="text-5xl font-extrabold tracking-[-0.04em]">Sửa bản tin</h1>
      <PostForm isAdmin post={post} />
    </div>
  );
}

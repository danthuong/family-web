import type { Metadata } from "next";

import { PostForm } from "@/components/news/PostForm";
import { requireMember } from "@/lib/session";

export const metadata: Metadata = { title: "Bản tin mới" };

export default async function NewPostPage() {
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 pt-6">
      <h1 className="text-5xl font-extrabold tracking-[-0.04em]">{isAdmin ? "Đăng bản tin" : "Gửi bản tin"}</h1>
      <PostForm isAdmin={isAdmin} />
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";

import { MediaUploadForm } from "@/components/media/MediaUploadForm";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

export const metadata: Metadata = { title: "Tải ảnh lên" };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function NewMediaPage({ searchParams }: PageProps<"/media/new">) {
  const sp = await searchParams;
  const me = await requireMember();
  const personId = typeof sp.person === "string" && UUID.test(sp.person) ? sp.person : null;
  const api = await serverApi();
  const person = personId ? (await api.GET("/api/people/{person_id}", { params: { path: { person_id: personId } } })).data ?? null : null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <div>
        <Link href={person ? `/people/${person.id}` : "/media"} className="text-ink-soft hover:text-ink">
          ← {person ? person.full_name : "Thư viện"}
        </Link>
        <h1 className="mt-4 text-4xl font-extrabold tracking-[-0.035em] sm:text-5xl">Tải ảnh & tư liệu</h1>
      </div>
      <MediaUploadForm isAdmin={me.role === "admin"} person={person} />
    </div>
  );
}

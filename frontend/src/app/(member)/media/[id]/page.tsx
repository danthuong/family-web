import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MediaAdminActions, SetAvatarButton } from "@/components/media/MediaActions";
import { Badge } from "@/components/ui/Badge";
import { serverApi } from "@/lib/api/server";
import { formatLongDate } from "@/lib/posts";
import { formatBytes } from "@/lib/media";
import { requireMember } from "@/lib/session";

export const metadata: Metadata = { title: "Ảnh" };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function MediaDetailPage({ params }: PageProps<"/media/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  const api = await serverApi();
  const { data: m } = await api.GET("/api/media/{media_id}", { params: { path: { media_id: id } } });
  if (!m) notFound();
  const isImage = m.kind === "image";

  return (
    <div className="flex flex-col gap-8">
      <Link href="/media" className="text-ink-soft hover:text-ink">
        ← Thư viện
      </Link>
      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <div className="overflow-hidden rounded-[2rem] border border-line bg-paper-dark">
          {isImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn
            <img src={m.file_url} alt={m.caption || m.filename || "Ảnh"} className="mx-auto max-h-[75vh] w-auto object-contain" />
          ) : (
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-4 p-8 text-center">
              <span className="rounded-xl bg-son px-3 py-1.5 text-lg font-bold text-on-son">PDF</span>
              <p className="text-xl font-semibold break-all">{m.filename}</p>
              <p className="text-ink-soft">{formatBytes(m.size)}</p>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-6">
          {m.status !== "approved" && <Badge tone="bronze">Đang chờ duyệt — chỉ bạn và ban quản trị xem được</Badge>}
          <div>
            <h1 className="text-3xl leading-tight font-extrabold tracking-tight">{m.caption || (isImage ? "Ảnh không có chú thích" : m.filename)}</h1>
            {m.taken_y && <p className="mt-2 text-lg text-ink-soft">Năm {m.taken_y}</p>}
          </div>

          {m.people.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-ink-soft">Trong ảnh</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {m.people.map((p) => (
                  <li key={p.id}>
                    <Link href={`/people/${p.id}`} className="block rounded-full bg-paper-dark px-4 py-1.5 font-medium hover:bg-line">
                      {p.full_name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <dl className="grid gap-3 border-t border-line pt-5 text-sm">
            {m.uploaded_by_name && (
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">Người tải lên</dt>
                <dd className="font-medium">{m.uploaded_by_name}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-ink-soft">Ngày tải lên</dt>
              <dd className="font-medium">{formatLongDate(m.created_at)}</dd>
            </div>
            {m.width && m.height && (
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">Kích thước</dt>
                <dd className="font-medium">
                  {m.width}×{m.height}
                </dd>
              </div>
            )}
          </dl>

          <a href={`${m.file_url}${isImage ? "?download=true" : ""}`} className="press rounded-full bg-son px-6 py-3 text-center font-semibold text-on-son hover:bg-son-dark">
            Tải về
          </a>

          {isImage && m.status === "approved" && m.people.length > 0 && (
            <div className="flex flex-col gap-2">
              {m.people.map((p) => (
                <SetAvatarButton key={p.id} mediaId={m.id} person={p} isAdmin={isAdmin} />
              ))}
            </div>
          )}

          {isAdmin && m.status === "approved" && <MediaAdminActions media={m} />}
        </aside>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";

import { Comments } from "@/components/news/Comments";
import { DeletePostButton } from "@/components/news/DeletePostButton";
import { Reactions } from "@/components/news/Reactions";
import { IconCalendar, IconPin } from "@/components/site/Icons";
import { MediaGallery } from "@/components/media/MediaGallery";
import { ImageSlot } from "@/components/site/ImageSlot";
import { serverApi } from "@/lib/api/server";
import { categoryLabel, formatEventDate, formatLongDate } from "@/lib/posts";
import { getMe } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(id: string) {
  if (!UUID.test(id)) return null;
  const api = await serverApi();
  const { data } = await api.GET("/api/posts/{post_id}", { params: { path: { post_id: id } } });
  return data ?? null;
}

export async function generateMetadata({ params }: PageProps<"/news/[id]">): Promise<Metadata> {
  const post = await load((await params).id);
  return { title: post?.title ?? "Bản tin" };
}

export default async function PostPage({ params }: PageProps<"/news/[id]">) {
  const { id } = await params;
  const [post, me] = await Promise.all([load(id), getMe()]);
  if (!post) notFound();
  const isAdmin = me?.role === "admin";
  const api = await serverApi();
  const { data: comments } = await api.GET("/api/posts/{post_id}/comments", { params: { path: { post_id: post.id } } });

  return (
    <article className="mx-auto flex max-w-3xl flex-col pt-6">
      <Link href="/news" className="self-start text-ink-soft hover:text-ink">
        ← Tất cả bản tin
      </Link>
      <p className="mt-8 flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded-full bg-paper-dark px-3 py-1 font-semibold">{categoryLabel(post.category)}</span>
        <span className="text-ink-soft">{formatLongDate(post.published_at)}</span>
        {post.pinned && <span className="font-semibold text-son">· Ghim</span>}
      </p>
      <h1 className="mt-5 text-4xl leading-[1.08] font-extrabold tracking-[-0.035em] sm:text-6xl">{post.title}</h1>
      {post.excerpt && <p className="mt-6 text-2xl leading-relaxed text-ink-soft">{post.excerpt}</p>}

      {(post.event_date || post.event_place) && (
        <div className="mt-8 grid gap-4 rounded-3xl border border-line bg-paper-dark p-6 sm:grid-cols-2">
          {post.event_date && (
            <p className="flex gap-3">
              <IconCalendar className="mt-0.5 shrink-0" />
              <span>
                <span className="block text-sm text-ink-soft">Thời gian</span>
                <span className="text-lg font-semibold">{formatEventDate(post.event_date)}</span>
              </span>
            </p>
          )}
          {post.event_place && (
            <p className="flex gap-3">
              <IconPin className="mt-0.5 shrink-0" />
              <span>
                <span className="block text-sm text-ink-soft">Địa điểm</span>
                <span className="text-lg font-semibold">{post.event_place}</span>
              </span>
            </p>
          )}
        </div>
      )}

      {post.cover_url && <ImageSlot src={post.cover_url} alt={post.title} className="mt-10 aspect-[16/9] rounded-3xl" />}

      {post.body_md.trim() && (
        <div className="prose-giapha mt-10 text-lg sm:text-xl">
          <ReactMarkdown skipHtml>{post.body_md}</ReactMarkdown>
        </div>
      )}

      {post.media.length > 0 && (
        <section className="mt-12" aria-labelledby="attachments">
          <h2 id="attachments" className="mb-4 text-xl font-extrabold tracking-tight">
            Ảnh & tài liệu đính kèm
          </h2>
          <MediaGallery items={post.media} />
        </section>
      )}

      <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6 text-ink-soft">
        <span>
          {post.author_name && (
            <>
              Đăng bởi <strong className="text-ink">{post.author_name}</strong>
            </>
          )}
          {post.approved_by_name && post.approved_by_name !== post.author_name && <> · duyệt bởi {post.approved_by_name}</>}
        </span>
        {isAdmin && (
          <span className="flex gap-3">
            <Link href={`/news/${post.id}/edit`} className="press rounded-full bg-son px-5 py-2.5 font-semibold text-on-son hover:bg-son-dark">
              Sửa
            </Link>
            <DeletePostButton id={post.id} title={post.title} />
          </span>
        )}
      </footer>

      <div className="mt-10 flex flex-col gap-12">
        <Reactions postId={post.id} initial={post.reactions} />
        <Comments postId={post.id} initial={comments ?? { items: [], has_older: false }} total={post.comment_count} />
      </div>
    </article>
  );
}

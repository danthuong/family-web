import type { Metadata } from "next";
import Link from "next/link";

import { PostCounts } from "@/components/news/NewsCard";
import { IconArrowRight, IconCalendar, IconPin } from "@/components/site/Icons";
import { serverApi } from "@/lib/api/server";
import {
  CATEGORIES,
  categoryLabel,
  formatEventDate,
  formatLongDate,
  isCategory,
  timelineDate,
  type PostSummary,
} from "@/lib/posts";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Bản tin" };
const PAGE = 10;

export default async function NewsPage({ searchParams }: PageProps<"/news">) {
  const sp = await searchParams;
  const category = isCategory(sp.category) ? sp.category : undefined;
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));
  const api = await serverApi();
  const [me, { data }] = await Promise.all([
    getMe(),
    api.GET("/api/posts", {
      params: { query: { category, limit: PAGE, offset: (page - 1) * PAGE } },
    }),
  ]);
  const isAdmin = me?.role === "admin";
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const [featured, ...rest] = page === 1 ? items : [undefined, ...items];
  const href = (q: { category?: string; page?: number }) => {
    const p = new URLSearchParams();
    if (q.category) p.set("category", q.category);
    if (q.page && q.page > 1) p.set("page", String(q.page));
    const s = p.toString();
    return s ? `/news?${s}` : "/news";
  };

  return (
    <div className="flex flex-col gap-12 pt-6">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">
            Bản tin
          </h1>
          <p className="mt-4 max-w-md text-2xl leading-snug text-ink-soft">
            Thông báo, sự kiện, tin vui tin buồn trong dòng họ.
          </p>
        </div>
        <Link
          href="/news/new"
          className="press rounded-full bg-son px-6 py-3 text-lg font-semibold text-on-son hover:bg-son-dark"
        >
          {isAdmin ? "Đăng bản tin" : "Gửi bản tin"}
        </Link>
      </header>

      <nav aria-label="Lọc theo loại" className="-mx-1 flex flex-wrap gap-2">
        <Chip href={href({})} active={!category}>
          Tất cả
        </Chip>
        {CATEGORIES.map((c) => (
          <Chip
            key={c.value}
            href={href({ category: c.value })}
            active={category === c.value}
          >
            {c.label}
          </Chip>
        ))}
      </nav>

      {items.length === 0 ? (
        <div className="rounded-[2rem] border border-dashed border-line bg-paper-dark p-12 text-center">
          <p className="text-2xl font-extrabold tracking-tight">
            Chưa có bản tin nào
            {category ? ` mục “${categoryLabel(category)}”` : ""}.
          </p>
          <p className="mt-2 text-ink-soft">
            {isAdmin
              ? "Bản tin admin đăng sẽ hiện ngay cho mọi người."
              : "Bạn có thể gửi bản tin; ban quản trị sẽ duyệt trước khi đăng."}
          </p>
        </div>
      ) : (
        <>
          {featured && <Featured post={featured} />}
          {rest.length > 0 && (
            <ol className="relative flex flex-col gap-5 sm:pl-36">
              <span
                aria-hidden
                className="absolute top-2 bottom-2 left-[7.6rem] hidden w-px bg-line sm:block"
              />
              {rest.map((p) => p && <TimelineItem key={p.id} post={p} />)}
            </ol>
          )}
          {total > PAGE && (
            <div className="flex items-center justify-center gap-3">
              {page > 1 && (
                <Link
                  href={href({ category, page: page - 1 })}
                  className="press rounded-full border border-line px-5 py-2.5 font-semibold hover:bg-paper-dark"
                >
                  ← Mới hơn
                </Link>
              )}
              <span className="text-ink-soft">
                Trang {page}/{Math.ceil(total / PAGE)}
              </span>
              {page * PAGE < total && (
                <Link
                  href={href({ category, page: page + 1 })}
                  className="press rounded-full border border-line px-5 py-2.5 font-semibold hover:bg-paper-dark"
                >
                  Cũ hơn →
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full px-4 py-2 font-medium transition-colors ${active ? "bg-son text-on-son" : "border border-line bg-surface hover:bg-paper-dark"}`}
    >
      {children}
    </Link>
  );
}

function Featured({ post }: { post: PostSummary }) {
  return (
    <article
      className={`rounded-[2rem] bg-paper-dark p-8 sm:p-12 ${post.cover_url ? "grid items-center gap-10 lg:grid-cols-[1fr_24rem]" : ""}`}
    >
      <div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="press rounded-full bg-son px-3 py-1 font-bold text-on-son">
            {post.pinned ? "Ghim" : "Mới nhất"}
          </span>
          <span className="font-semibold">{categoryLabel(post.category)}</span>
          <span className="text-ink-soft">
            {formatLongDate(post.published_at)}
          </span>
        </div>
        <h2 className="mt-5 max-w-3xl text-4xl leading-[1.08] font-extrabold tracking-[-0.035em] sm:text-5xl">
          <Link
            href={`/news/${post.id}`}
            className="hover:underline hover:decoration-4 hover:underline-offset-8"
          >
            {post.title}
          </Link>
        </h2>
        {post.excerpt && (
          <p className="mt-5 max-w-2xl text-xl leading-relaxed text-ink-soft">
            {post.excerpt}
          </p>
        )}
        <EventLine post={post} />
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <Link
            href={`/news/${post.id}`}
            className="press flex items-center gap-2 rounded-full bg-son px-6 py-3 font-semibold text-on-son hover:bg-son-dark"
          >
            Đọc tiếp <IconArrowRight size={18} />
          </Link>
          <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <PostCounts post={post} />
              {post.author_name && <Author name={post.author_name} />}
            </span>
        </div>
      </div>
      {post.cover_url && (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn
        <img
          src={post.cover_url}
          alt=""
          className="aspect-[4/3] w-full rounded-3xl object-cover lg:order-last"
        />
      )}
    </article>
  );
}

function TimelineItem({ post }: { post: PostSummary }) {
  const d = timelineDate(post.published_at);
  return (
    <li className="relative">
      <div className="mb-2 sm:absolute sm:top-6 sm:-left-36 sm:mb-0 sm:w-28 sm:text-right">
        <p className="text-4xl leading-none font-extralight tabular-nums">
          {d.day}
        </p>
        <p className="mt-1 text-sm font-semibold text-ink-soft">{d.month}</p>
      </div>
      <span
        aria-hidden
        className="absolute top-8 -left-[1.2rem] hidden size-2.5 rounded-full bg-ink sm:block"
      />
      <article className="lift flex gap-6 rounded-[1.75rem] border border-line bg-surface p-6 sm:p-8">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink-soft">
            {categoryLabel(post.category)}
          </p>
          <h2 className="mt-2 text-2xl leading-snug font-extrabold tracking-tight">
            <Link
              href={`/news/${post.id}`}
              className="hover:underline hover:underline-offset-4"
            >
              {post.title}
            </Link>
          </h2>
          {post.excerpt && (
            <p className="mt-3 max-w-2xl text-lg text-ink-soft">
              {post.excerpt}
            </p>
          )}
          <EventLine post={post} />
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <Link
              href={`/news/${post.id}`}
              className="font-semibold underline decoration-2 underline-offset-4"
            >
              Đọc tiếp
            </Link>
            <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <PostCounts post={post} />
              {post.author_name && <Author name={post.author_name} />}
            </span>
          </div>
        </div>
        {post.cover_thumb_url && (
          // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn
          <img
            src={post.cover_thumb_url}
            alt=""
            loading="lazy"
            className="hidden size-36 shrink-0 rounded-2xl object-cover sm:block"
          />
        )}
      </article>
    </li>
  );
}

function EventLine({ post }: { post: PostSummary }) {
  if (!post.event_date && !post.event_place) return null;
  return (
    <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-ink-soft">
      {post.event_date && (
        <span className="flex items-center gap-2">
          <IconCalendar size={18} /> {formatEventDate(post.event_date)}
        </span>
      )}
      {post.event_place && (
        <span className="flex items-center gap-2">
          <IconPin size={18} /> {post.event_place}
        </span>
      )}
    </p>
  );
}

function Author({ name }: { name: string }) {
  const initial = name.trim().split(/\s+/).pop()?.[0]?.toUpperCase() ?? "?";
  return (
    <span className="flex items-center gap-2.5 text-sm">
      <span className="flex size-9 items-center justify-center rounded-full bg-surface font-bold ring-1 ring-line">
        {initial}
      </span>
      <span>
        <span className="text-ink-soft">Đăng bởi </span>
        <span className="font-semibold">{name}</span>
      </span>
    </span>
  );
}

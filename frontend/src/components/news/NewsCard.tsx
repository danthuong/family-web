import Link from "next/link";

import { IconArrowUpRight, IconCalendar, IconTree } from "@/components/site/Icons";
import { categoryLabel, formatEventDate, formatLongDate, timelineDate, type PostSummary } from "@/lib/posts";

/** "3 cảm xúc · 5 bình luận"; chưa có gì thì không hiện. */
export function PostCounts({ post }: { post: PostSummary }) {
  const parts = [
    post.reaction_count > 0 && `${post.reaction_count} cảm xúc`,
    post.comment_count > 0 && `${post.comment_count} bình luận`,
  ].filter(Boolean);
  return parts.length ? <span className="text-sm text-ink-soft tabular-nums">{parts.join(" · ")}</span> : null;
}

/** Thẻ bản tin dạng lưới (trang chủ). */
export function NewsCard({ post }: { post: PostSummary }) {
  return (
    <Link
      href={`/news/${post.id}`}
      className="group lift flex h-full flex-col overflow-hidden rounded-[2rem] border border-line bg-surface"
    >
      {post.cover_thumb_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn
        <img src={post.cover_thumb_url} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
      ) : (
        <PostCoverFallback post={post} bare className="aspect-[16/9]" />
      )}
      <div className="flex flex-1 flex-col p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <span className="rounded-full bg-paper-dark px-3 py-1 text-sm font-semibold">{categoryLabel(post.category)}</span>
          <span className="text-sm text-ink-soft">{formatLongDate(post.published_at)}</span>
        </div>
        <p className="mt-5 text-2xl leading-snug font-extrabold tracking-tight text-balance">{post.title}</p>
        {post.excerpt && <p className="mt-3 line-clamp-3 text-lg text-ink-soft">{post.excerpt}</p>}
        {post.event_date && (
          <p className="mt-4 flex items-center gap-2 text-ink-soft">
            <IconCalendar size={18} /> {formatEventDate(post.event_date)}
          </p>
        )}
        <div className="mt-auto pt-6">
          <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
            <span className="flex min-w-0 flex-col gap-0.5">
              {post.author_name && <span className="truncate text-sm text-ink-soft">Đăng bởi {post.author_name}</span>}
              <PostCounts post={post} />
            </span>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line transition-colors group-hover:bg-son group-hover:text-on-son">
              <IconArrowUpRight size={18} />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

/** Dòng sự kiện (danh sách "Sự kiện sắp tới"). */
export function EventRow({ post }: { post: PostSummary }) {
  const d = timelineDate(post.event_date);
  return (
    <li className="border-b border-line">
      <Link href={`/news/${post.id}`} className="group grid gap-3 py-8 sm:grid-cols-[14rem_1fr_auto] sm:gap-8">
        <div>
          <p className="font-bold">
            {d.day} {d.month}
          </p>
          <p className="text-sm text-ink-soft">{categoryLabel(post.category)}</p>
        </div>
        <div>
          <p className="text-2xl leading-snug tracking-tight group-hover:underline group-hover:underline-offset-4">{post.title}</p>
          <p className="mt-2 text-ink-soft">
            {formatEventDate(post.event_date)}
            {post.event_place ? ` · ${post.event_place}` : ""}
          </p>
        </div>
        <IconArrowUpRight className="hidden text-ink-soft sm:block" />
      </Link>
    </li>
  );
}

/** Bìa trang trí khi bản tin chưa có ảnh: chữ chuyên mục + ngày, nền ấm. */
export function PostCoverFallback({ post, bare = false, className = "" }: { post: PostSummary; bare?: boolean; className?: string }) {
  const d = timelineDate(post.event_date ?? post.published_at);
  return (
    <div className={`relative flex flex-col justify-between overflow-hidden bg-band p-7 text-on-band sm:p-9 ${className}`}>
      <IconTree size={260} className="pointer-events-none absolute -right-10 -bottom-12 opacity-[0.07]" aria-hidden />
      <span className="relative font-semibold opacity-70">{bare ? "" : categoryLabel(post.category)}</span>
      <span className="relative">
        <span className="block text-7xl leading-none font-extralight tracking-tight sm:text-8xl">{d.day}</span>
        <span className="mt-2 block text-lg text-on-band-soft">{d.month}</span>
      </span>
    </div>
  );
}

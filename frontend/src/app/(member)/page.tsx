import Link from "next/link";
import ReactMarkdown from "react-markdown";

import { ClanTreePreview } from "@/components/home/ClanTreePreview";
import { EventRow, NewsCard, PostCoverFallback } from "@/components/news/NewsCard";
import { IconArrowRight, IconIncense, IconPin, IconTree, IconUsers } from "@/components/site/Icons";
import { CountUp } from "@/components/site/CountUp";
import { ImageSlot } from "@/components/site/ImageSlot";
import { Reveal } from "@/components/site/Reveal";
import { Avatar } from "@/components/people/Avatar";
import { serverApi } from "@/lib/api/server";
import { clanDisplayName } from "@/lib/clan";
import { lunarDayMonth, type MemorialOut, solarParts, untilLabel } from "@/lib/lunar";
import { categoryLabel, formatLongDate } from "@/lib/posts";
import { getClan, getMe } from "@/lib/session";
import { siteImage, siteImageHint } from "@/lib/siteImages";

export default async function HomePage() {
  const api = await serverApi();
  const [{ data: clan }, me, { data: latest }, { data: upcoming }, { data: today }, { data: memorials }, { data: preview }] = await Promise.all([
    getClan(),
    getMe(),
    api.GET("/api/posts", { params: { query: { limit: 5 } } }),
    api.GET("/api/posts", { params: { query: { upcoming: true, limit: 4 } } }),
    api.GET("/api/calendar/today"),
    api.GET("/api/events/memorials", { params: { query: { days: 30, limit: 6 } } }),
    api.GET("/api/tree", { params: { query: { depth: 1, direction: "down" } } }),
  ]);
  const tree = clan?.founder_id ? preview : undefined;
  const heroImage = siteImage("hero");
  const aboutImage = siteImage("about");
  const memorialsSoon = memorials?.items ?? [];
  const isAdmin = me?.role === "admin";
  const name = clanDisplayName(clan?.name);
  const posts = latest?.items ?? [];
  const featured = posts[0];
  const grid = posts.length > 1 ? posts.slice(1, 5) : posts;
  const events = upcoming?.items ?? [];
  const hint = (k: "hero" | "about") => (isAdmin ? siteImageHint(k) : null);

  return (
    <div className="flex flex-col">
      {/* ---------- Hero ---------- */}
      <section className="grid items-center gap-10 pt-6 pb-12 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:pt-12">
        <div>
          <h1 className="text-[clamp(3rem,9vw,6.5rem)] leading-[0.95] font-extrabold tracking-[-0.045em]">{name}</h1>
          <div className="mt-6 flex items-center gap-5">
            <span className="text-base font-semibold text-ink-soft">Gia phả dòng họ</span>
            <span className="h-px flex-1 bg-line" />
          </div>
          {today && (
            <p className="mt-4 text-lg font-medium text-ink-soft">
              Hôm nay {lunarDayMonth(today.lunar_day, today.lunar_month)}
              {today.leap ? " (nhuận)" : ""}, năm {today.year_name}
            </p>
          )}
          <p className="mt-6 max-w-xl text-xl leading-relaxed text-ink-soft sm:text-2xl">
            {clan?.tagline || "Nơi con cháu cùng lưu giữ cội nguồn, kết nối các thế hệ trong dòng họ."}
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
            <Link
              href={clan?.founder_id ? "/tree" : "/people/new?type=root"}
              className="press rounded-full bg-son px-7 py-3.5 text-lg font-semibold text-on-son hover:bg-son-dark"
            >
              {clan?.founder_id ? "Xem cây gia phả" : isAdmin ? "Thêm Thủy tổ" : "Đề xuất Thủy tổ"}
            </Link>
            <Link
              href={me?.person_id ? `/tree?root=${me.person_id}&focus=1` : "/me#who"}
              className="text-lg font-medium underline decoration-line decoration-2 underline-offset-8 hover:decoration-ink"
            >
              {me?.person_id ? "Tôi ở đâu trong cây?" : "Bạn là ai trong cây?"}
            </Link>
          </div>
        </div>

        {/* Bản tin nổi bật */}
        {featured ? (
          <Link href={`/news/${featured.id}`} className="group block">
            <div className="rounded-[2rem] border border-line bg-paper-dark p-5 sm:p-7">
              {featured.cover_url ? (
                <ImageSlot src={featured.cover_url} alt={featured.title} className="aspect-[16/10] rounded-2xl" />
              ) : (
                <PostCoverFallback post={featured} className="aspect-[16/10] rounded-2xl" />
              )}
            </div>
            <p className="mt-5 text-sm font-medium text-ink-soft">
              {categoryLabel(featured.category)} · {formatLongDate(featured.published_at)}
            </p>
            <p className="mt-2 text-2xl leading-snug font-extrabold tracking-tight group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4 sm:text-3xl">
              {featured.title}
            </p>
            {featured.excerpt && <p className="mt-2 line-clamp-2 text-ink-soft">{featured.excerpt}</p>}
          </Link>
        ) : tree?.root_id ? (
          <ClanTreePreview tree={tree} />
        ) : (
          <div className="flex aspect-[4/3] flex-col items-center justify-center gap-4 rounded-[2rem] border border-dashed border-line bg-paper-dark p-8 text-center">
            <p className="text-2xl font-extrabold tracking-tight">Chưa có bản tin nào</p>
            <p className="max-w-sm text-ink-soft">Thông báo họp họ, giỗ tổ, tin vui tin buồn trong họ sẽ hiện ở đây.</p>
            <Link href="/news/new" className="press rounded-full bg-son px-5 py-2.5 font-semibold text-on-son hover:bg-son-dark">
              {isAdmin ? "Đăng bản tin đầu tiên" : "Gửi bản tin"}
            </Link>
          </div>
        )}
      </section>

      {(heroImage || isAdmin) && (
      <ImageSlot
        src={heroImage}
        alt={`Quê hương ${name}`}
        label="Ảnh nhà thờ họ / quê hương"
        hint={hint("hero")}
        className="aspect-[16/9] rounded-[2rem] sm:aspect-[8/3]"
      />
      )}

      {/* ---------- Về dòng họ ---------- */}
      <section className="grid gap-12 py-24 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Về dòng họ</h2>
          {aboutImage || isAdmin ? (
            <ImageSlot
              src={aboutImage}
              alt="Ảnh giới thiệu dòng họ"
              label="Ảnh giới thiệu (bàn thờ tổ, gia phả cổ, họp họ…)"
              hint={hint("about")}
              className="mt-8 aspect-[4/3] rounded-3xl border border-line"
            />
          ) : featured && tree?.root_id ? (
            <div className="mt-8">
              <ClanTreePreview tree={tree} />
            </div>
          ) : null}
          <div className="mt-8 flex items-start gap-6 border-t border-line pt-8">
            <p className="text-6xl font-extralight tracking-tight tabular-nums">{clan?.generation_count ? <CountUp value={clan.generation_count} /> : "—"}</p>
            <div>
              <p className="text-xl font-bold">đời được ghi trong gia phả</p>
              <p className="mt-1 text-ink-soft">{clan?.origin_place ? `Quê gốc: ${clan.origin_place}` : "Quê gốc: chưa cập nhật"}</p>
            </div>
          </div>
        </div>
        <div>
          {clan?.intro_md ? (
            <div className="prose-giapha text-xl leading-relaxed sm:text-2xl sm:leading-relaxed">
              <ReactMarkdown skipHtml>{clan.intro_md}</ReactMarkdown>
            </div>
          ) : (
            <p className="text-2xl leading-relaxed text-ink-soft">
              {isAdmin ? (
                <>
                  Chưa có lời giới thiệu dòng họ.{" "}
                  <Link href="/admin/settings" className="font-semibold text-son underline underline-offset-4">
                    Viết lời giới thiệu
                  </Link>
                </>
              ) : (
                "Ban quản trị đang cập nhật lời giới thiệu dòng họ."
              )}
            </p>
          )}
          <p className="mt-10 font-bold">Thông tin dòng họ</p>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            <InfoRow icon={<IconTree />} title="Thủy tổ">
              {clan?.founder_id ? (
                <Link href={`/people/${clan.founder_id}`} className="underline underline-offset-4">
                  Xem hồ sơ Thủy tổ
                </Link>
              ) : (
                "Chưa có trong cây"
              )}
            </InfoRow>
            <InfoRow icon={<IconIncense />} title="Ngày giỗ tổ">
              {clan?.ancestor_memorial || "Chưa cập nhật"}
            </InfoRow>
            <InfoRow icon={<IconPin />} title="Nhà thờ họ">
              {clan?.ancestral_hall_address || "Chưa cập nhật"}
            </InfoRow>
            <InfoRow icon={<IconUsers />} title="Thành viên tham gia">
              {clan?.member_count ?? 0} người đã có tài khoản trên trang gia phả
            </InfoRow>
          </ul>
          {isAdmin && (
            <Link href="/admin/settings" className="mt-4 inline-block text-sm font-medium text-son underline underline-offset-4">
              Sửa thông tin dòng họ
            </Link>
          )}
        </div>
      </section>

      {/* ---------- Bản tin ---------- */}
      <section className="full-bleed bg-paper-dark py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Bản tin dòng họ</h2>
              <p className="mt-3 text-xl text-ink-soft">Thông báo, sự kiện, tin vui tin buồn trong họ.</p>
            </div>
            <div className="flex gap-3">
              <Link href="/news/new" className="press rounded-full border border-line bg-surface px-5 py-2.5 font-semibold hover:bg-paper">
                {isAdmin ? "Đăng bản tin" : "Gửi bản tin"}
              </Link>
              <Link href="/news" className="press flex items-center gap-2 rounded-full bg-son px-5 py-2.5 font-semibold text-on-son hover:bg-son-dark">
                Tất cả <IconArrowRight size={18} />
              </Link>
            </div>
          </div>
          {grid.length > 0 ? (
            <div className="mt-12 grid gap-6 md:grid-cols-2">
              {grid.map((p, i) => (
                <Reveal key={p.id} delay={(i % 2) * 90} className="h-full">
                  <NewsCard post={p} />
                </Reveal>
              ))}
            </div>
          ) : (
            <p className="mt-12 rounded-3xl border border-dashed border-line bg-surface p-10 text-center text-lg text-ink-soft">
              Chưa có bản tin nào.
            </p>
          )}
        </div>
      </section>

      {/* ---------- Con số ---------- */}
      <section className="full-bleed bg-band py-24 text-on-band">
        <div className="mx-auto max-w-6xl px-5 text-center">
          <h2 className="text-4xl font-extrabold tracking-[-0.04em] sm:text-6xl">Dòng họ qua những con số</h2>
          <p className="text-balance mx-auto mt-4 max-w-xl text-lg text-on-band-soft">
            Mỗi con số là công sức của con cháu cùng nhau ghi chép, bổ sung gia phả.
          </p>
          <Reveal className="mt-14 grid gap-10 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-on-band/15">
            <Stat label="Người trong gia phả" value={clan?.person_count ?? 0} />
            <Stat label="Đời được ghi lại" value={clan?.generation_count ?? 0} />
            <Stat label="Con cháu tham gia" value={clan?.member_count ?? 0} />
          </Reveal>
        </div>
      </section>

      {/* ---------- Sự kiện sắp tới ---------- */}
      <section className="pt-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Sự kiện sắp tới</h2>
          <Link href="/events" className="press flex items-center gap-2 rounded-full border border-line px-5 py-2.5 font-semibold hover:bg-paper-dark">
            Lịch giỗ & sự kiện <IconArrowRight size={18} />
          </Link>
        </div>
        {memorialsSoon.length > 0 && (
          <div className="mt-10">
            <h3 className="flex items-center gap-2 text-xl font-bold">
              <IconIncense /> Ngày giỗ trong 30 ngày tới
            </h3>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {memorialsSoon.map((m, i) => (
                <Reveal as="li" key={`${m.person.id}-${m.date}`} delay={i * 60}>
                  <MemorialCard m={m} />
                </Reveal>
              ))}
            </ul>
          </div>
        )}
        {events.length > 0 ? (
          <ul className="mt-10 border-t border-line">
            {events.map((p) => (
              <EventRow key={p.id} post={p} />
            ))}
          </ul>
        ) : (
          <p className="mt-10 border-y border-line py-10 text-lg text-ink-soft">
            Chưa có sự kiện nào sắp diễn ra. Khi đăng bản tin, chọn ngày diễn ra để sự kiện hiện ở đây.
          </p>
        )}
      </section>
    </div>
  );
}

function InfoRow({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4 py-5">
      <span className="mt-0.5 text-ink-soft">{icon}</span>
      <div>
        <p className="text-lg font-bold">{title}</p>
        <div className="mt-1 text-ink-soft">{children}</div>
      </div>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="px-6">
      <p className="text-xl font-bold">{label}</p>
      <p className="mt-2 text-7xl font-extralight tracking-tight tabular-nums sm:text-8xl">
        <CountUp value={value} />
      </p>
    </div>
  );
}

function MemorialCard({ m }: { m: MemorialOut }) {
  const s = solarParts(m.date);
  return (
    <>
      <Link href={`/people/${m.person.id}`} className="lift flex items-center gap-3 rounded-3xl border border-line bg-surface p-4">
        <Avatar url={m.person.avatar_url} name={m.person.full_name} gender={m.person.gender} size={48} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold">{m.person.full_name}</p>
          <p className="text-sm text-ink-soft">
            {s.day}/{s.month} · giỗ {lunarDayMonth(m.lunar_day, m.lunar_month)}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${m.days_until <= 7 ? "bg-son text-on-son" : "bg-paper-dark"}`}>
          {untilLabel(m.days_until)}
        </span>
      </Link>
    </>
  );
}

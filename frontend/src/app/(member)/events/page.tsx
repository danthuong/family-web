import type { Metadata } from "next";
import Link from "next/link";

import { EventRow } from "@/components/news/NewsCard";
import { Avatar } from "@/components/people/Avatar";
import { serverApi } from "@/lib/api/server";
import { lunarDayMonth, type MemorialOut, solarParts, untilLabel } from "@/lib/lunar";

export const metadata: Metadata = { title: "Lịch giỗ & sự kiện" };

const RANGES = [
  { days: 30, label: "30 ngày tới" },
  { days: 90, label: "3 tháng tới" },
  { days: 365, label: "Cả năm" },
];

export default async function EventsPage({ searchParams }: PageProps<"/events">) {
  const sp = await searchParams;
  const days = RANGES.find((r) => String(r.days) === sp.days)?.days ?? 90;
  const api = await serverApi();
  const [{ data: today }, { data: memorials }, { data: events }] = await Promise.all([
    api.GET("/api/calendar/today"),
    api.GET("/api/events/memorials", { params: { query: { days, limit: 300 } } }),
    api.GET("/api/posts", { params: { query: { upcoming: true, limit: 10 } } }),
  ]);
  const items = memorials?.items ?? [];
  const groups = new Map<string, { label: string; items: MemorialOut[] }>();
  for (const m of items) {
    const s = solarParts(m.date);
    const g = groups.get(s.monthKey) ?? { label: s.monthLabel, items: [] };
    g.items.push(m);
    groups.set(s.monthKey, g);
  }

  return (
    <div className="flex flex-col gap-12">
      <header className="flex flex-col gap-3">
        <h1 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Lịch giỗ</h1>
        {today && (
          <p className="text-xl text-ink-soft">
            Hôm nay {lunarDayMonth(today.lunar_day, today.lunar_month)}
            {today.leap ? " (nhuận)" : ""} năm {today.year_name} âm lịch.
          </p>
        )}
        <nav aria-label="Khoảng thời gian" className="mt-2 flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <Link
              key={r.days}
              href={`/events?days=${r.days}`}
              aria-current={r.days === days ? "page" : undefined}
              className={`rounded-full px-4 py-2 font-medium ${r.days === days ? "bg-son text-on-son" : "border border-line hover:bg-paper-dark"}`}
            >
              {r.label}
            </Link>
          ))}
        </nav>
      </header>

      {items.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-line p-10 text-center text-lg text-ink-soft">
          Không có ngày giỗ nào trong khoảng này. Ngày giỗ được tính từ ngày mất (âm hoặc dương) hoặc ngày giỗ ghi trong hồ sơ.
        </p>
      ) : (
        [...groups.entries()].map(([key, g]) => (
          <section key={key}>
            <h2 className="border-b border-line pb-3 text-2xl font-bold first-letter:uppercase">{g.label}</h2>
            <ul className="divide-y divide-line">
              {g.items.map((m) => (
                <MemorialRow key={`${m.person.id}-${m.date}`} m={m} />
              ))}
            </ul>
          </section>
        ))
      )}
      {memorials && memorials.total > items.length && (
        <p className="text-ink-soft">Đang hiện {items.length}/{memorials.total} ngày giỗ.</p>
      )}

      <section>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl font-extrabold tracking-[-0.04em]">Sự kiện sắp tới</h2>
          <Link href="/news?category=event" className="font-semibold text-son underline underline-offset-4">
            Tất cả sự kiện
          </Link>
        </div>
        {events?.items.length ? (
          <ul className="mt-6 border-t border-line">
            {events.items.map((p) => (
              <EventRow key={p.id} post={p} />
            ))}
          </ul>
        ) : (
          <p className="mt-6 border-y border-line py-8 text-lg text-ink-soft">Chưa có sự kiện nào sắp diễn ra.</p>
        )}
      </section>
    </div>
  );
}

function MemorialRow({ m }: { m: MemorialOut }) {
  const s = solarParts(m.date);
  const p = m.person;
  return (
    <li>
      <Link href={`/people/${p.id}`} className="group grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-5 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:gap-6">
        <div className="rounded-2xl border border-line bg-surface py-2 text-center">
          <p className="text-3xl font-extrabold tabular-nums">{s.day}</p>
          <p className="text-xs text-ink-soft">tháng {s.month}</p>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 max-sm:hidden">
            <Avatar url={p.avatar_url} name={p.full_name} gender={p.gender} size={48} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xl font-bold group-hover:underline group-hover:underline-offset-4">{p.full_name}</p>
            <p className="text-ink-soft">
              Giỗ {lunarDayMonth(m.lunar_day, m.lunar_month)} · <span className="capitalize">{s.weekday}</span>
              {p.generation ? ` · Đời ${p.generation}` : ""}
            </p>
            <p className="text-sm text-ink-soft">
              {m.anniversary ? `Giỗ lần thứ ${m.anniversary}` : "Chưa rõ năm mất"}
              {m.derived ? " · tính từ ngày mất" : ""}
              {p.context ? ` · ${p.context}` : ""}
            </p>
          </div>
        </div>
        <span
          className={`col-start-2 justify-self-start rounded-full px-3 py-1 text-sm font-semibold sm:col-start-3 sm:justify-self-end ${m.days_until <= 7 ? "bg-son text-on-son" : "bg-paper-dark"}`}
        >
          {untilLabel(m.days_until)}
        </span>
      </Link>
    </li>
  );
}

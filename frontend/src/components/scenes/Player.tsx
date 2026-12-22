"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { THEME_FADE_EVENT } from "@/lib/constants";

import { type Layer, ONE_WAY, cameraFrames } from "./camera";

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (cb: () => void) => {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const useReduced = () => useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);

/** Khung tranh có đang nằm trên màn hình không: khuất thì dừng cho nhẹ máy. */
function useOnScreen(ref: React.RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: 0.15 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref]);
  return on;
}

function PauseButton({ paused, onClick }: { paused: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={paused ? "Chạy tiếp" : "Tạm dừng"}
      className="press ml-1 flex size-11 shrink-0 items-center justify-center rounded-full border border-line hover:bg-paper-dark"
    >
      <svg width={16} height={16} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
        <path d={paused ? "M4 2.5 L13 8 L4 13.5 Z" : "M4 2.5 H6.5 V13.5 H4 Z M9.5 2.5 H12 V13.5 H9.5 Z"} />
      </svg>
    </button>
  );
}

// Mỗi chặng: chú thích, từ giây nào, và giây để bay tới khi bấm chấm.
const STOPS = [
  { key: "front", caption: "Nhà thờ họ", note: "Câu đối: cây nghìn cành bởi có gốc, nước muôn dòng bởi có nguồn", from: 0, at: 0 },
  { key: "door", caption: "Cửa bức bàn", note: "Bốn cánh chạm mai, sen, trúc, cúc", from: 7.5, at: 11 },
  { key: "altar", caption: "Bàn thờ cụ Tổ", note: "Tượng cụ Tổ trên ngai rồng", from: 15.6, at: 21.9 },
];
const CYCLE = ONE_WAY * 2;
/** Vị trí trên đường đi (mili giây, 0 → ONE_WAY), dù đang đi vào hay lùi ra. */
const along = (time: number) => {
  const m = ((time % CYCLE) + CYCLE) % CYCLE;
  return m <= ONE_WAY ? m : CYCLE - m;
};
const stopAt = (time: number) => STOPS.findLastIndex((s) => along(time) >= s.from * 1000);

/** Đổi tốc độ mọi lớp cùng lúc, tính từ vị trí `from`, để không lớp nào lệch nhịp. */
function setRate(list: Animation[], rate: number, from: number) {
  const start = Number(document.timeline.currentTime ?? 0) - from / rate;
  list.forEach((a) => {
    a.playbackRate = rate;
    a.startTime = start;
  });
}

/** Cú máy liền mạch qua các lớp tranh (data-layer trong children), tiến vào rồi lùi ra, lặp mãi. */
export function JourneyPlayer({ children, label, className = "" }: { children: React.ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const anims = useRef<Animation[]>([]);
  const flight = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(0);
  const reduced = useReduced();
  const running = useOnScreen(ref) && !paused && !reduced;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const frames = cameraFrames();
    const list = (Object.keys(frames) as Layer[]).flatMap((k) => {
      const target = el.querySelector(k === "left" || k === "right" ? `[data-door="${k}"]` : `[data-layer="${k}"]`);
      if (!target) return [];
      const a = target.animate(frames[k], { duration: ONE_WAY, iterations: Infinity, direction: "alternate" });
      a.pause();
      return [a];
    });
    anims.current = list;
    return () => {
      if (flight.current) clearTimeout(flight.current);
      list.forEach((a) => a.cancel());
    };
  }, []);

  useEffect(() => {
    const list = anims.current;
    if (!running) return;
    // Cùng một mốc bắt đầu cho mọi lớp để không lớp nào lệch nhịp.
    const t = Number(list[0]?.currentTime ?? 0);
    const start = Number(document.timeline.currentTime ?? 0) - t;
    list.forEach((a) => (a.startTime = start));
    // Trang đang tan màu: lướt thật chậm rồi tăng tốc dần trở lại.
    let easing: ReturnType<typeof setInterval> | undefined;
    const slowDown = () => {
      if (flight.current) return;
      clearInterval(easing);
      const began = performance.now();
      const step = () => {
        const s = Math.min(1, Math.max(0, (performance.now() - began - 650) / 900));
        if (flight.current || s >= 1) clearInterval(easing);
        if (!flight.current) setRate(list, 0.1 + 0.9 * s * s * (3 - 2 * s), Number(list[0]?.currentTime ?? 0));
      };
      step();
      easing = setInterval(step, 40);
    };
    window.addEventListener(THEME_FADE_EVENT, slowDown);
    const tick = setInterval(() => setNow(stopAt(Number(list[0]?.currentTime ?? 0))), 200);
    return () => {
      clearInterval(tick);
      clearInterval(easing);
      window.removeEventListener(THEME_FADE_EVENT, slowDown);
      if (flight.current) clearTimeout(flight.current);
      flight.current = null;
      const at = Number(list[0]?.currentTime ?? 0);
      list.forEach((a) => {
        a.playbackRate = 1;
        a.pause();
        a.currentTime = at;
      });
    };
  }, [running]);

  /** Bay nhanh tới một chặng theo đường gần nhất; đang dừng thì hiện luôn chặng đó. */
  const go = (k: number) => {
    const list = anims.current;
    const t = Number(list[0]?.currentTime ?? 0);
    const target = STOPS[k].at * 1000;
    const lap = Math.floor(t / CYCLE) * CYCLE;
    const goal = [lap + target, lap + CYCLE - target, lap + CYCLE + target]
      .filter((g) => g >= 0)
      .reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
    setNow(k);
    if (!running) {
      list.forEach((a) => (a.currentTime = goal));
      return;
    }
    if (flight.current) clearTimeout(flight.current);
    const ms = Math.max(500, Math.min(2200, Math.abs(goal - t) / 5));
    if (Math.abs(goal - t) < 50) return;
    setRate(list, (goal - t) / ms, t);
    flight.current = setTimeout(() => {
      flight.current = null;
      setRate(list, 1, goal);
    }, ms);
  };

  return (
    <figure>
      <div ref={ref} role="img" aria-label={label} data-running={running} className={`sc-stage relative isolate overflow-hidden ${className}`}>
        <div className="sc-box">{children}</div>
      </div>
      <figcaption className="mt-4 flex items-start justify-between gap-4">
        {/* Các chú thích xếp chồng một ô để chiều cao không đổi khi chuyển chặng. */}
        <div className="grid min-w-0">
          {STOPS.map((s, k) => (
            <div key={s.key} aria-hidden={k !== now} className={`transition-opacity duration-500 [grid-area:1/1] ${k === now ? "" : "opacity-0"}`}>
              <p className="font-semibold">{s.caption}</p>
              <p className="mt-0.5 text-sm text-balance text-ink-soft">{s.note}</p>
            </div>
          ))}
        </div>
        <div className="flex shrink-0 items-center">
          {STOPS.map((s, k) => (
            <button key={s.key} type="button" onClick={() => go(k)} aria-label={`Tới: ${s.caption}`} aria-current={k === now} className="group flex h-11 w-8 items-center justify-center rounded-full">
              <span className={`size-2.5 rounded-full transition-colors duration-300 ${k === now ? "bg-son" : "bg-line group-hover:bg-ink-soft"}`} />
            </button>
          ))}
          {!reduced && <PauseButton paused={paused} onClick={() => setPaused(!paused)} />}
        </div>
      </figcaption>
    </figure>
  );
}

/** Một bức tranh đứng yên, chỉ có khói, nến, ánh đèn lay động. */
export function PicturePlayer({ children, label, caption, note, className = "" }: { children: React.ReactNode; label: string; caption: string; note: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const reduced = useReduced();
  const running = useOnScreen(ref) && !paused;
  return (
    <figure>
      <div ref={ref} role="img" aria-label={label} data-running={running} className={`sc-stage relative isolate overflow-hidden ${className}`}>
        <div className="sc-box">{children}</div>
      </div>
      <figcaption className="mt-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-semibold">{caption}</p>
          <p className="mt-0.5 text-sm text-ink-soft">{note}</p>
        </div>
        {!reduced && <PauseButton paused={paused} onClick={() => setPaused(!paused)} />}
      </figcaption>
    </figure>
  );
}

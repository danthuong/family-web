import { FretFrame } from "@/components/phaky/Fret";
import { years, type Entry, type Generation } from "@/lib/phaky";

/**
 * Phả đồ in một trang A4 ngang: đời trên là ô ngang, đời đông người chuyển sang ô chữ dọc.
 * Đông quá một trang thì chỉ vẽ các đời đầu cho chữ còn đọc được, các đời sau xem ở phần phả hệ.
 */
const PAGE = { w: 273, h: 184 };
const BOX = { x: 15, y: 40, w: 243, h: 118 };
const WIDE = { w: 36, h: 10.5, gap: 3 };
const TALL = { w: 6.2, h: 28, gap: 1.4 };
const ROW_GAP = 7;
const MIN_SCALE = 0.72;

type Plan = { gens: number; wide: number; scale: number; width: number; height: number; x: Map<Entry, number> };

const kidsOf = (e: Entry) => e.children.flatMap((c) => c.entries).sort((a, b) => Number(a.code.split(".")[1]) - Number(b.code.split(".")[1]));

/** Xếp cây với `wide` đời đầu là ô ngang; trả về tâm ngang của từng ô. */
function plan(gens: Generation[], count: number, wide: number): Plan {
  const own = (e: Entry) => (e.depth < wide ? WIDE.w + WIDE.gap : TALL.w + TALL.gap);
  const span = new Map<Entry, number>();
  for (let d = count - 1; d >= 0; d--)
    for (const e of gens[d].entries) {
      const below = d + 1 < count ? kidsOf(e).reduce((s, k) => s + span.get(k)!, 0) : 0;
      span.set(e, Math.max(own(e), below));
    }
  const x = new Map<Entry, number>();
  const root = gens[0].entries[0];
  const left = new Map<Entry, number>([[root, 0]]);
  for (let d = 0; d < count; d++)
    for (const e of gens[d].entries) {
      const kids = d + 1 < count ? kidsOf(e) : [];
      const total = kids.reduce((s, k) => s + span.get(k)!, 0);
      let cursor = left.get(e)! + (span.get(e)! - total) / 2;
      x.set(e, left.get(e)! + span.get(e)! / 2);
      for (const k of kids) {
        left.set(k, cursor);
        cursor += span.get(k)!;
      }
    }
  const width = span.get(root)!;
  const height = Math.min(wide, count) * WIDE.h + Math.max(0, count - wide) * TALL.h + (count - 1) * ROW_GAP;
  return { gens: count, wide, width, height, x, scale: Math.min(1.25, BOX.w / width, BOX.h / height) };
}

/** Vẽ được nhiều đời nhất mà chữ còn đọc được; cùng số đời thì ưu tiên ô ngang. */
function choose(gens: Generation[]): Plan {
  for (let count = gens.length; count > 1; count--) {
    const fits = Array.from({ length: count }, (_, i) => plan(gens, count, count - i)).filter((p) => p.scale >= MIN_SCALE);
    if (fits.length) return fits.find((p) => p.scale >= 0.9) ?? fits.reduce((a, b) => (b.scale > a.scale ? b : a));
  }
  return plan(gens, 1, 1);
}

export function Chart({ gens, clan }: { gens: Generation[]; clan: string }) {
  const p = choose(gens);
  const rowY = Array.from({ length: p.gens }, (_, d) => Math.min(d, p.wide) * (WIDE.h + ROW_GAP) + Math.max(0, d - p.wide) * (TALL.h + ROW_GAP));
  const rowH = (d: number) => (d < p.wide ? WIDE.h : TALL.h);
  const ox = BOX.x + (BOX.w - p.width * p.scale) / 2;
  const oy = BOX.y + Math.min(8, (BOX.h - p.height * p.scale) / 2);
  const shown = gens.slice(0, p.gens).flatMap((g) => g.entries);
  const last = gens[p.gens - 1].number;
  const title = `Phả đồ ${clan.replace(/^Họ /, "họ ")}`;
  return (
    <section className="phaky-chart">
      <svg viewBox={`0 0 ${PAGE.w} ${PAGE.h}`} role="img" aria-label={title}>
        <FretFrame w={PAGE.w} h={PAGE.h} />
        <text x={PAGE.w / 2} y={28} textAnchor="middle" fontSize={Math.min(9, 200 / (title.length * 0.55))} fontWeight={700} fill="#b3261e">
          {title}
        </text>
        <g transform={`translate(${ox} ${oy}) scale(${p.scale})`}>
          <g fill="none" stroke="#8b5e34" strokeWidth={0.35}>
            {shown.map((e) => {
              const kids = e.depth + 1 < p.gens ? kidsOf(e) : [];
              if (!kids.length) return null;
              const from = rowY[e.depth] + rowH(e.depth);
              const to = rowY[e.depth + 1];
              const mid = (from + to) / 2;
              const xs = kids.map((k) => p.x.get(k)!);
              const cx = p.x.get(e)!;
              return (
                <path key={e.code} d={`M${cx} ${from} V${mid} M${Math.min(cx, ...xs)} ${mid} H${Math.max(cx, ...xs)} ${xs.map((x) => `M${x} ${mid} V${to}`).join(" ")}`} />
              );
            })}
          </g>
          {shown.map((e) => (
            <Box key={e.code} e={e} wide={e.depth < p.wide} x={p.x.get(e)!} y={rowY[e.depth]} />
          ))}
        </g>
        <g fontSize={3.1} fill="#55555b">
          <rect x={20} y={161.4} width={4} height={3} rx={0.5} fill="#fbeae6" stroke="#b3261e" strokeWidth={0.3} />
          <text x={25.5} y={164}>Nam</text>
          <rect x={36} y={161.4} width={4} height={3} rx={0.5} fill="#fff" stroke="#c8963e" strokeWidth={0.3} />
          <text x={41.5} y={164}>Nữ</text>
          <text x={PAGE.w - 20} y={164} textAnchor="end">
            {p.gens < gens.length ? `Vẽ tới đời ${last}. Các đời sau xem ở phần phả hệ.` : "Anh chị bên trái, em bên phải."}
          </text>
        </g>
      </svg>
    </section>
  );
}

function Box({ e, wide, x, y }: { e: Entry; wide: boolean; x: number; y: number }) {
  const name = e.person.is_placeholder ? "Chưa rõ tên" : e.person.full_name;
  const life = years(e.person);
  const root = e.depth === 0;
  const w = wide ? WIDE.w : TALL.w;
  const h = wide ? WIDE.h : TALL.h;
  const male = e.person.gender === "male";
  const fit = (max: number, room: number) => Math.min(max, room / (name.length * 0.54));
  return (
    <g transform={`translate(${x} ${y})`} textAnchor="middle">
      <rect
        x={-w / 2}
        width={w}
        height={h}
        rx={0.9}
        fill={root ? "#b3261e" : male ? "#fbeae6" : "#fff"}
        stroke={root || male ? "#b3261e" : "#c8963e"}
        strokeWidth={0.35}
        strokeDasharray={e.person.is_placeholder ? "1 0.8" : undefined}
      />
      {wide ? (
        <>
          <text y={life ? 4.9 : 6.5} fontSize={fit(3.5, w - 3)} fontWeight={600} fill={root ? "#fff" : "#1c1c1e"}>
            {name}
          </text>
          {life && (
            <text y={8.6} fontSize={2.6} fill={root ? "#fbeae6" : "#55555b"}>
              {life}
            </text>
          )}
        </>
      ) : (
        <text transform={`translate(1.1 ${h / 2}) rotate(-90)`} fontSize={fit(3.2, h - 3)} fontWeight={500} fill="#1c1c1e">
          {name}
        </text>
      )}
    </g>
  );
}

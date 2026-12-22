/**
 * Các chi tiết vẽ dùng chung cho tranh nhà thờ họ (SVG), đồ lại từ ảnh chụp thật.
 * Màu lấy từ biến --sc-* (scenes.css) nên tự đổi theo giao diện sáng / tối.
 */

export type Tone =
  | "ink" | "sky" | "roof" | "roof2" | "wood" | "wood2" | "wood3" | "stone" | "stone2" | "wall" | "lion" | "lion2"
  | "tile" | "tile2" | "leaf" | "leaf2" | "gold" | "gold2" | "cape" | "robe" | "robe2" | "face" | "hair" | "lotus"
  | "lotus2" | "lamp" | "glass" | "bark" | "blue" | "brick" | "brick2" | "dark" | "cloud" | "far";

export const tone = (t: Tone) => `var(--sc-${t})`;

export function P({ d, f, s = "ink", w = 1.4, o }: { d: string; f?: Tone; s?: Tone | null; w?: number; o?: number }) {
  return (
    <path
      d={d}
      fill={f ? tone(f) : "none"}
      stroke={s ? tone(s) : "none"}
      strokeWidth={w}
      opacity={o}
    />
  );
}

export const box = (x: number, y: number, w: number, h: number) => `M${x} ${y} h${w} v${h} h${-w} Z `;
const n = (v: number) => Number(v.toFixed(1));
export const disc = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z `;

/** Dải hồi văn chạm nổi: `count` ô vuông xoáy cạnh `s`. */
export const fret = (x: number, y: number, count: number, s: number) =>
  Array.from({ length: count }, (_, k) => {
    const g = n(s * 0.3);
    return `M${n(x + k * s * 1.35)} ${n(y)} v${-s} h${s} v${n(s * 0.75)} h${n(-s + g * 1.2)} v${-g} h${n(s * 0.3)} `;
  }).join("");

/** Dải cánh sen xếp liền nhau, đáy ở `y`. */
export const petals = (x: number, y: number, count: number, w: number, h: number) =>
  Array.from({ length: count }, (_, k) => {
    const a = n(x + k * w);
    return `M${a} ${y} C${n(a - w * 0.1)} ${n(y - h * 0.7)} ${n(a + w * 0.3)} ${n(y - h * 0.8)} ${n(a + w / 2)} ${n(y - h)} C${n(a + w * 0.7)} ${n(y - h * 0.8)} ${n(a + w * 1.1)} ${n(y - h * 0.7)} ${n(a + w)} ${y} M${n(a + w / 2)} ${n(y - h * 0.65)} V${n(y - h * 0.2)} `;
  }).join("");

/* ---------- Cửa bức bàn ---------- */

/** Một cánh cửa: ô chạm trên, hai hàng con tiện, ô chạm giữa, pano lớn, ô chạm dưới. Trả về nét theo từng lớp. */
export function doorLeaf(x: number, y: number, w: number, h: number) {
  const m = w * 0.11;
  const iw = w - 2 * m;
  const at = (a: number, b: number) => ({ y: y + h * a, h: h * (b - a) });
  const small = [at(0.03, 0.13), at(0.46, 0.55), at(0.88, 0.97)];
  const rows = [at(0.17, 0.29), at(0.31, 0.43)];
  const big = at(0.59, 0.85);
  const cx = x + w / 2;
  let carve = "";
  for (const s of small) {
    const my = s.y + s.h / 2;
    const k = iw * 0.36;
    // Hoa dây: một bông giữa, hai nhánh cuộn hai bên.
    carve += `M${n(cx - k)} ${n(my)} q${n(k * 0.3)} ${n(-s.h * 0.35)} ${n(k * 0.62)} 0 t${n(k * 0.38)} 0 M${n(cx + k)} ${n(my)} q${n(-k * 0.3)} ${n(s.h * 0.35)} ${n(-k * 0.62)} 0 t${n(-k * 0.38)} 0 `;
    carve += disc(cx, my, n(Math.max(1, s.h * 0.13)));
  }
  let bars = "";
  let beads = "";
  for (const r of rows)
    for (let k = 0; k < 4; k++) {
      const bx = x + m + (iw * (k + 0.5)) / 4;
      bars += `M${n(bx)} ${n(r.y)} v${n(r.h)} `;
      beads += disc(bx, r.y + r.h * 0.5, n(iw * 0.045)) + disc(bx, r.y + r.h * 0.2, n(iw * 0.028)) + disc(bx, r.y + r.h * 0.8, n(iw * 0.028));
    }
  return {
    frame: box(n(x), n(y), n(w), n(h)),
    panels: [...small, big].map((s) => box(n(x + m), n(s.y), n(iw), n(s.h))).join(""),
    glass: rows.map((s) => box(n(x + m), n(s.y), n(iw), n(s.h))).join(""),
    bars,
    beads,
    carve,
    big: { x: x + m, y: big.y, w: iw, h: big.h },
  };
}

/* ---------- Trụ biểu ---------- */

/** Trụ biểu trước sân: đế thắt cổ bồng, thân có câu đối, lồng đèn, mái nhỏ, ngọn lửa phượng. Gốc toạ độ: giữa chân trụ. */
export function Pillar({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <P f="stone" d="M-48 0 H48 V-12 C40 -16 35 -22 33 -32 C30 -40 28 -46 28 -54 H-28 C-28 -46 -30 -40 -33 -32 C-35 -22 -40 -16 -48 -12 Z" />
      <P w={1} d={"M-31 -48 H31 M-33 -34 H33 " + petals(-33, -14, 3, 22, 18)} />
      <P f="stone" d={box(-27, -272, 54, 218)} />
      <P f="gold" s="gold2" d="M0 -264 L8 -256 H15 V-68 H8 L0 -60 L-8 -68 H-15 V-256 H-8 Z" />
      <text className="sc-han" textAnchor="middle" fontSize={19} fill={tone("hair")}>
        {[...text].map((c, k) => (
          <tspan key={k} x={0} y={-233 + k * 26.5}>
            {c}
          </tspan>
        ))}
      </text>
      <P f="stone2" d="M-34 -272 H34 V-280 H-34 Z" />
      <P f="stone" d={box(-27, -328, 54, 48)} />
      <P f="stone2" w={1} d={box(-20, -322, 40, 36)} />
      <P s="wall" w={1.6} d="M-20 -304 H-8 V-314 H8 V-304 H20 M-8 -304 V-294 H8 V-304 M0 -322 V-314 M0 -294 V-286" />
      <P f="stone" d="M-50 -340 C-42 -330 -32 -344 -24 -354 H24 C32 -344 42 -330 50 -340 C49 -328 38 -326 30 -328 H-30 C-38 -326 -49 -328 -50 -340 Z" />
      <P
        f="stone"
        d="M0 -354 C-20 -360 -30 -378 -25 -398 C-19 -388 -15 -386 -12 -390 C-17 -406 -9 -422 0 -434 C9 -422 17 -406 12 -390 C15 -386 19 -388 25 -398 C30 -378 20 -360 0 -354 Z"
      />
      <P w={1} d="M0 -424 V-360 M-19 -384 C-14 -372 -8 -364 0 -360 M19 -384 C14 -372 8 -364 0 -360 M-8 -404 C-6 -392 -3 -384 0 -378 M8 -404 C6 -392 3 -384 0 -378" />
    </g>
  );
}

/* ---------- Sư tử đá ---------- */

const CURLS = (() => {
  let d = "";
  const ring: [number, number][] = [
    [27, 60], [20, 48], [20, 35], [26, 23], [37, 14], [50, 10], [63, 14], [74, 23], [80, 35], [80, 48], [73, 60],
  ];
  for (const [x, y] of ring) d += `M${x - 5} ${y + 2} a5.5 5.5 0 1 1 7 4 a3 3 0 1 1 1 -5 `;
  return d;
})();

/** Sư tử đá trắng ngồi, đặt chân lên quả cầu, trên bệ cánh sen. Gốc toạ độ: giữa đáy bệ. */
export function Lion({ x, y, size, flip = false }: { x: number; y: number; size: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -size : size} ${size}) translate(-50 -164)`}>
      <P f="stone2" d="M-6 158 H106 V164 H-6 Z" />
      <P f="lion2" d="M0 128 H100 V136 H94 V150 H100 V158 H0 V150 H6 V136 H0 Z" />
      <P w={0.9} d={"M38 136 H62 L50 149 Z " + petals(9, 150, 3, 9, 12) + petals(64, 150, 3, 9, 12)} />
      <P
        f="lion"
        d="M18 128 C8 112 12 92 24 78 C30 70 26 62 22 56 C12 44 14 24 28 16 C38 4 62 4 72 16 C86 24 88 44 78 56 C74 62 72 70 78 78 C90 92 92 112 84 128 Z"
      />
      <P f="lion2" w={1} d={CURLS} />
      <P f="lion" d="M30 34 C34 22 66 22 70 34 C74 50 68 66 50 67 C32 66 26 50 30 34 Z" />
      <P w={1.7} d="M32 35 C37 29 44 31 47 37 M68 35 C63 29 56 31 53 37" />
      <P f="hair" s={null} d={disc(40.5, 40, 2.4) + disc(59.5, 40, 2.4)} />
      <P f="lion2" w={1.1} d="M50 38 C46 42 42 46 43 49 C46 52 54 52 57 49 C58 46 54 42 50 38 Z" />
      <P f="robe" w={1.1} d="M35 54 C42 51 58 51 65 54 C64 63 36 63 35 54 Z" />
      <P f="lion" w={0.8} d="M39 53 l2.5 4 l2.5 -4 M56 53 l2.5 4 l2.5 -4" />
      <P f="lion2" w={1.1} d="M29 72 C40 80 60 80 71 72 L72 79 C60 87 40 87 28 79 Z" />
      <P f="gold" s="gold2" w={1.1} d={disc(50, 88, 5)} />
      <P f="lion" d="M32 84 C27 98 28 108 24 120 C22 126 26 128 30 128 H44 C48 128 47 122 44 118 C46 108 46 98 44 88" />
      <P f="lion" d="M68 84 C74 94 74 102 70 110" />
      <P f="lion2" d={disc(65, 117, 11)} />
      <P w={0.9} d="M55 113 q10 6 20 0 M57 123 q8 -5 16 0 M65 106 V128" />
      <P w={1} d="M14 108 a8 8 0 1 1 9 8 a4.5 4.5 0 1 1 1 -8 M86 108 a8 8 0 1 0 -9 8 a4.5 4.5 0 1 0 -1 -8 M27 126 v-4 M33 127 v-5 M39 126 v-4" />
    </g>
  );
}

/* ---------- Cây cảnh, mây, hoa ---------- */

/** Tán lá: khối mềm nhiều thuỳ. */
function crown(cx: number, cy: number, rx: number, ry: number) {
  const k = 9;
  let d = "";
  for (let a = 0; a <= k; a++) {
    const t = (a / k) * Math.PI * 2 - Math.PI / 2;
    const px = n(cx + rx * Math.cos(t));
    const py = n(cy + ry * Math.sin(t));
    d += a === 0 ? `M${px} ${py} ` : `A${n(rx * 0.42)} ${n(ry * 0.52)} 0 0 1 ${px} ${py} `;
  }
  return d + "Z ";
}

/** Những chiếc lá nhỏ rải đều trong tán (vị trí tính sẵn, không ngẫu nhiên để server và trình duyệt khớp nhau). */
function leaves(cx: number, cy: number, rx: number, ry: number, count: number) {
  let d = "";
  for (let k = 0; k < count; k++) {
    const r = Math.sqrt((k + 0.5) / count) * 0.88;
    const t = k * 2.39996;
    const px = n(cx + rx * r * Math.cos(t));
    const py = n(cy + ry * r * Math.sin(t));
    const s = k % 2 ? 1 : -1;
    d += `M${px} ${py} q${4 * s} 1 ${6 * s} 7 q${-5 * s} -1 ${-6 * s} -7 Z `;
  }
  return d;
}

/** Cây si trong chậu đá. Gốc toạ độ: giữa đáy chậu. */
export function Bonsai({ x, y, size, flip = false }: { x: number; y: number; size: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -size : size} ${size})`}>
      <P f="bark" d="M-12 -62 C-8 -80 -16 -92 -10 -108 C-6 -120 -16 -132 -20 -146 L-10 -140 C-6 -132 0 -128 4 -136 L12 -152 L15 -146 C10 -130 8 -118 8 -106 C8 -92 14 -78 16 -62 Z" />
      <g className="sc-sway" style={{ transformOrigin: "0px -70px" }}>
        <P f="leaf2" d={crown(-32, -138, 34, 24) + crown(34, -136, 36, 25)} />
        <P f="leaf" d={crown(0, -168, 38, 32)} />
        <P f="leaf" d={crown(-28, -118, 24, 14) + crown(34, -114, 24, 14)} />
        <P f="leaf2" w={0.6} d={leaves(0, -170, 34, 28, 22) + leaves(-30, -118, 20, 10, 8) + leaves(34, -114, 20, 10, 8)} />
        <P f="leaf" w={0.6} d={leaves(-36, -142, 28, 18, 11) + leaves(40, -140, 28, 18, 11)} />
      </g>
      <P f="stone2" d="M-34 0 C-30 -8 -34 -12 -40 -16 H40 C34 -12 30 -8 34 0 H24 C20 -6 -20 -6 -24 0 Z" />
      <P f="stone" d="M-54 -62 H54 L44 -16 H-44 Z" />
      <P f="stone" d="M-59 -70 H59 V-60 H-59 Z" />
      <P w={1} d={"M-42 -53 H42 L36 -24 H-36 Z " + fret(-29, -32, 4, 12)} />
    </g>
  );
}

export function Cloud({ x, y, size, slow = false }: { x: number; y: number; size: number; slow?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <g className={slow ? "sc-drift slow" : "sc-drift"}>
        <P
          f="cloud"
          w={1.2 / size}
          d="M-62 18 C-74 18 -76 2 -62 0 C-62 -16 -40 -20 -32 -8 C-26 -30 8 -32 14 -10 C26 -20 46 -12 44 4 C58 4 60 18 48 18 Z"
        />
        <P w={1.2 / size} d="M-32 -8 C-30 2 -16 2 -16 -6 M14 -10 C14 0 28 2 28 -6" />
      </g>
    </g>
  );
}

/** Hoa sen nở, gốc toạ độ ở đài hoa. `lamp` = đèn sen vàng, ngược lại là sen hồng. */
export function Lotus({ x, y, size, lamp = false }: { x: number; y: number; size: number; lamp?: boolean }) {
  const a: Tone = lamp ? "lamp" : "lotus";
  const b: Tone = lamp ? "gold" : "lotus2";
  const line: Tone = lamp ? "gold2" : "robe";
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <P f={b} s={line} w={1.1} d="M-8 0 C-28 -2 -40 -12 -44 -24 C-30 -24 -18 -18 -10 -8 Z M8 0 C28 -2 40 -12 44 -24 C30 -24 18 -18 10 -8 Z" />
      <P f={a} s={line} w={1.1} d="M-6 0 C-26 -10 -32 -26 -30 -40 C-18 -34 -8 -22 -4 -8 Z M6 0 C26 -10 32 -26 30 -40 C18 -34 8 -22 4 -8 Z" />
      <P f={b} s={line} w={1.1} d="M-3 0 C-18 -16 -20 -34 -14 -48 C-4 -38 0 -22 0 -6 Z M3 0 C18 -16 20 -34 14 -48 C4 -38 0 -22 0 -6 Z" />
      <P f={a} s={line} w={1.1} d="M0 2 C-12 -12 -11 -34 0 -50 C11 -34 12 -12 0 2 Z" />
      <P f={a} s={line} w={1.1} d="M0 4 C-14 4 -28 0 -36 -8 C-22 -14 -8 -8 0 4 C8 -8 22 -14 36 -8 C28 0 14 4 0 4 Z" />
    </g>
  );
}

/** Mảng hoa văn lặp (ngói vảy, gạch tường…). `id` phải khác nhau giữa các cảnh cùng trang. */
export function TilePatterns({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={`${id}-tiles`} width={18} height={16} patternUnits="userSpaceOnUse">
        <path d="M0 0 a9 8 0 0 0 18 0 M-9 8 a9 8 0 0 0 18 0 a9 8 0 0 0 18 0" fill="none" stroke={tone("roof2")} strokeWidth={1.3} />
      </pattern>
      <pattern id={`${id}-brick`} width={72} height={48} patternUnits="userSpaceOnUse">
        <path d="M0 0 H72 M0 24 H72 M18 0 V24 M54 24 V48" fill="none" stroke={tone("brick2")} strokeWidth={1.4} />
      </pattern>
    </defs>
  );
}

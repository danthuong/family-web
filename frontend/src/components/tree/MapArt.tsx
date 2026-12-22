/**
 * Hình vẽ nét mực cho nền bản đồ của cây: cảnh vật (mặt trời, mây, núi, sóng, thuyền,
 * ruộng lúa, Vịnh Hạ Long, cây cỏ) và đặc sản Hải Dương.
 * Mọi hình vẽ theo pixel màn hình quanh gốc (0, 0); chỗ gọi đặt chúng bằng <OnScreen>.
 */

type Kind = "sun" | "stars" | "cloud" | "mountains" | "wave" | "boat" | "karst" | "rice" | "tree" | "grass";

const PATHS: Record<Exclude<Kind, "sun" | "stars" | "rice">, string> = {
  cloud:
    "M-30 8 C-30 -6 -12 -10 -4 0 C0 -14 24 -14 26 2 C40 0 46 14 34 18 H-28 C-36 18 -36 10 -30 8 Z M-4 0 C-2 8 8 8 8 2",
  mountains: "M-60 0 L-38 -30 L-26 -16 L-8 -46 L12 -14 L24 -26 L48 0 M-8 -46 L-2 -32 L-10 -24 M-38 -30 L-33 -20 M24 -26 L28 -16",
  wave: "M-30 0 q7.5 -8 15 0 t15 0 t15 0 t15 0 M-18 9 q7.5 -8 15 0 t15 0 t15 0",
  boat: "M-26 0 H26 L20 8 H-20 Z M0 0 V-40 M2 -38 Q18 -30 22 -4 H2 M2 -29 H15 M2 -20 H19 M2 -11 H21",
  karst:
    "M-40 0 C-38 -18 -34 -36 -26 -38 C-18 -36 -20 -14 -16 0 M-14 0 C-12 -10 -8 -22 -2 -22 C4 -20 4 -8 6 0 M8 0 C10 -16 16 -30 24 -30 C32 -28 30 -10 34 0 M-48 5 H44 M-36 11 H-10 M4 11 H32",
  tree: "M0 0 V-14 M-12 -14 C-18 -14 -18 -26 -10 -28 C-8 -38 8 -38 10 -28 C18 -26 18 -14 12 -14 Z",
  grass: "M-6 0 q1 -6 -2 -10 M0 0 q0 -8 2 -13 M6 0 q-1 -6 3 -9",
};

const RICE = (() => {
  let d = "";
  for (let row = 0; row < 3; row++) {
    const y = -row * 10;
    const x0 = -40 + row * 6;
    d += `M${x0} ${y} H${x0 + 80} `;
    for (let x = x0 + 6; x < x0 + 80; x += 10) d += `M${x} ${y} l-2 -6 M${x} ${y} l2 -6 `;
  }
  return d;
})();

/** Đặt nội dung theo pixel màn hình tại một điểm trên tấm bản đồ đang được phóng to theo `scale`. */
export function OnScreen({ x, y, scale, children }: { x: number; y: number; scale: number; children: React.ReactNode }) {
  return <g transform={`translate(${x} ${y}) scale(${1 / scale})`}>{children}</g>;
}

export function Scenery({ kind, size = 1, flip = false }: { kind: Kind; size?: number; flip?: boolean }) {
  const t = `scale(${flip ? -size : size} ${size})`;
  if (kind === "sun") {
    const rays = Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return `M${(22 * Math.cos(a)).toFixed(1)} ${(22 * Math.sin(a)).toFixed(1)} L${(30 * Math.cos(a)).toFixed(1)} ${(30 * Math.sin(a)).toFixed(1)}`;
    }).join(" ");
    // Sáng: mặt trời. Tối: trăng lưỡi liềm (CSS .bd-day / .bd-night chọn theo giao diện).
    return (
      <g transform={t}>
        <g className="bd-day bd-sun">
          <circle r={15} />
          <path d={rays} />
        </g>
        <g className="bd-night">
          <path d="M5 -15 A15 15 0 1 0 5 15 A11.5 11.5 0 1 1 5 -15 Z" className="bd-moon" />
          <Stars spots={[[26, -14], [34, 8], [-30, -22], [18, 26]]} />
        </g>
      </g>
    );
  }
  if (kind === "stars") {
    return (
      <g transform={t} className="bd-night">
        <Stars spots={[[0, 0], [28, -12], [52, 6], [-22, 16], [16, 22], [-40, -8]]} twinkle={[[38, -22], [-12, -18]]} />
      </g>
    );
  }
  return (
    <g transform={t}>
      <path d={kind === "rice" ? RICE : PATHS[kind]} stroke="currentColor" strokeWidth={1.2 / size} />
    </g>
  );
}

/** Sao đêm: chấm nhỏ, vài ngôi sao chữ thập. Không nhấp nháy. */
function Stars({ spots, twinkle = [] }: { spots: number[][]; twinkle?: number[][] }) {
  return (
    <g>
      {spots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 2 ? 1.2 : 1.7} className="bd-star" stroke="none" />
      ))}
      {twinkle.map(([x, y], i) => (
        <path key={i} d={`M${x} ${y - 5} V${y + 5} M${x - 5} ${y} H${x + 5}`} className="bd-star" />
      ))}
    </g>
  );
}

/* ---------- Đặc sản Hải Dương ---------- */

export type Specialty = { key: string; name: string; place: string; lon: number; lat: number; nudge?: [number, number] };

// Kinh/vĩ độ gần đúng nơi làm ra đặc sản (chấm đánh số trên bản đồ), không cần chính xác tới xã.
export const SPECIALTIES: Specialty[] = [
  { key: "gom", name: "Gốm Chu Đậu", place: "Nam Sách", lon: 106.37, lat: 21.02 },
  { key: "vai", name: "Vải thiều", place: "Thanh Hà", lon: 106.45, lat: 20.87 },
  // Trùng chỗ con dấu son (TP Hải Dương) nên lệch sang trái vài pixel.
  { key: "dauxanh", name: "Bánh đậu xanh", place: "TP Hải Dương", lon: 106.33, lat: 20.94, nudge: [-20, 0] },
  { key: "carot", name: "Cà rốt", place: "Đức Chính, Cẩm Giàng", lon: 106.2, lat: 20.97 },
  { key: "gai", name: "Bánh gai", place: "Ninh Giang", lon: 106.39, lat: 20.73 },
];

/** Chấm đánh số đúng chỗ trên bản đồ, khớp với số trong hàng chú thích. */
export function SpecialtySpot({ n, nudge = [0, 0] }: { n: number; nudge?: [number, number] }) {
  return (
    <g className="bd-fade" transform={`translate(${nudge[0]} ${nudge[1]})`}>
      <circle r={8} className="bd-spot-ring" />
      <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={600} className="bd-spot-num">
        {n}
      </text>
    </g>
  );
}

/** Cột chú thích đặc sản ở mép phải khung cây. */
/** Chú thích đặc sản: một hàng ở góc trên bên phải, nằm trên cây để thẻ không che mất chữ. */
export function SpecialtyLegend({ opacity }: { opacity: number }) {
  return (
    <div className="bd-legend pointer-events-none absolute top-3 right-3 rounded-2xl px-2 pt-2 pb-2.5" style={{ opacity }}>
      <p className="px-2 text-right text-xs font-semibold text-ink-soft">Đặc sản Hải Dương</p>
      <ol className="mt-1.5 flex">
        {SPECIALTIES.map((s, i) => (
          <li key={s.key} className="flex w-[92px] flex-col items-center px-1 text-center leading-tight">
            <svg width={44} height={44} viewBox="-24 -24 48 48" className="shrink-0 overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <circle r={22} className="bd-medal" />
              <g transform="scale(0.72)">
                <SpecialtyArt k={s.key} />
              </g>
              <g transform="translate(-17 -17)">
                <circle r={8} className="bd-spot-ring" />
                <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={600} className="bd-spot-num">
                  {i + 1}
                </text>
              </g>
            </svg>
            <p className="mt-1.5 text-xs font-semibold whitespace-nowrap text-ink">{s.name}</p>
            <p className="mt-0.5 text-[11px] text-balance text-ink-soft">{s.place}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function SpecialtyArt({ k }: { k: string }) {
  switch (k) {
    case "vai":
      // Chùm vải đỏ trên cành, hai lá.
      return (
        <g strokeWidth={1.3}>
          <path d="M-16 -18 C-8 -14 -2 -8 0 -2" stroke="var(--wood)" />
          <path d="M-12 -16 C-22 -26 -8 -30 -8 -18 Z M-4 -10 C2 -22 14 -16 2 -8 Z" fill="#7c9a5b" fillOpacity={0.35} stroke="#5f7d45" />
          {[
            [-2, 4],
            [-10, 9],
            [7, 9],
            [-2, 15],
          ].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r={6} fill="#c62828" fillOpacity={0.55} stroke="#9e1f1f" />
          ))}
        </g>
      );
    case "dauxanh":
      // Hộp bánh giấy vàng, bánh vuông xếp trên.
      return (
        <g strokeWidth={1.3} stroke="#9a6b1f">
          <path d="M-18 -2 H18 V14 H-18 Z" fill="#e7b84a" fillOpacity={0.45} />
          <path d="M-18 4 H18" />
          <path d="M-15 -12 h9 v9 h-9 Z M-4 -12 h9 v9 h-9 Z M7 -12 h9 v9 h-9 Z" fill="#f3dc9a" fillOpacity={0.8} />
        </g>
      );
    case "gai":
      // Bánh gai gói lá chuối khô, buộc lạt chữ thập.
      return (
        <g strokeWidth={1.3}>
          <path d="M-15 -15 H15 V15 H-15 Z" fill="#3b3a2c" fillOpacity={0.55} stroke="#6b5a35" />
          <path d="M-15 -3 H15 M-3 -15 V15" stroke="#c9a96e" strokeWidth={2} />
          <path d="M-12 8 l6 -6 M6 -12 l6 6" stroke="#c9a96e" strokeOpacity={0.6} />
        </g>
      );
    case "gom":
      // Bình gốm men trắng vẽ lam.
      return (
        <g strokeWidth={1.3}>
          <path
            d="M-6 -20 H6 M-5 -20 C-5 -14 -15 -10 -15 1 C-15 11 -8 17 0 17 C8 17 15 11 15 1 C15 -10 5 -14 5 -20"
            fill="#f6f3ea"
            stroke="#3b5b8c"
          />
          <path d="M-12 -2 q3 -5 6 0 t6 0 t6 0 t6 0 M-10 8 C-6 4 -2 4 0 8 C2 4 6 4 10 8" stroke="#3b5b8c" />
        </g>
      );
    case "carot":
      // Hai củ cà rốt có ngọn.
      return (
        <g strokeWidth={1.3}>
          <path d="M-14 -6 L-2 20 L2 -4 Z M-2 -8 L8 16 L12 -4 Z" fill="#e8842c" fillOpacity={0.6} stroke="#b35c12" />
          <path d="M-8 -6 l-6 -12 M-6 -6 l2 -14 M4 -8 l-2 -12 M6 -8 l6 -10" stroke="#5f7d45" />
        </g>
      );
    default:
      return null;
  }
}

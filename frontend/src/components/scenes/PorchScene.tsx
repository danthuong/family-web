import { Lion, P, box, disc, doorLeaf, petals, tone } from "./parts";

/**
 * Hiên nhà thờ nhìn gần. Dựng đúng theo hình học của FrontHouse, phóng to K lần quanh giữa cửa,
 * nên khi máy quay tiến tới, lớp này thay lớp toàn cảnh mà cột, cửa, sư tử vẫn trùng khít.
 */
export const DOOR_FRONT = { x: 800, y: 370 }; // giữa cửa trong FrontHouse
export const DOOR_NEAR = { x: 800, y: 290 }; // cùng điểm đó ở cảnh này
const H = 372;
export const K = H / 112;
const X = (v: number) => DOOR_NEAR.x + (v - DOOR_FRONT.x) * K;
const Y = (v: number) => DOOR_NEAR.y + (v - DOOR_FRONT.y) * K;
const r = (v: number) => Number(v.toFixed(1));
/** Ô chữ nhật cho bằng toạ độ của FrontHouse. */
const fbox = (x: number, y: number, w: number, h: number) => box(r(X(x)), r(Y(y)), r(w * K), r(h * K));

const COLS = [520, 706, 894, 1080];
const TOP = Y(314);
const W = 40.5 * K;
const X0 = X(719);

/* Bốn mùa trên pano: mai, sen, trúc, cúc. Vẽ trong ô 100×100. */
const SEASONS = [
  "M10 96 C30 80 34 60 52 48 C64 40 70 24 86 12 M52 48 C44 36 46 26 38 14 M34 66 C22 60 20 50 10 46 M66 34 C78 36 84 44 94 44 " +
    [[38, 14], [86, 12], [10, 46], [94, 44], [52, 48], [58, 26], [26, 74]].map(([x, y]) => disc(x, y, 3) + `M${x - 6} ${y} a3 3 0 1 1 3 -5 a3 3 0 1 1 6 0 a3 3 0 1 1 3 5 a3 3 0 1 1 -6 5 a3 3 0 1 1 -6 -5 `).join(""),
  "M50 96 C48 78 52 62 50 46 M28 96 C30 84 24 74 26 62 M74 96 C72 80 78 70 76 56 M50 46 C40 36 42 22 50 12 C58 22 60 36 50 46 Z M50 46 C36 44 30 32 32 20 C42 24 48 34 50 46 Z M50 46 C64 44 70 32 68 20 C58 24 52 34 50 46 Z M10 64 C14 50 38 50 42 64 C32 70 20 70 10 64 Z M62 58 C66 46 88 46 92 58 C82 64 72 64 62 58 Z",
  "M34 98 L40 4 M38 98 L44 4 M64 98 L62 10 M68 98 L66 10 M34 70 H39 M36 42 H41 M64 64 H68 M63 36 H67 M42 26 l22 -10 l-12 14 Z M42 26 l-26 -6 l18 12 Z M38 56 l-26 4 l22 6 Z M66 46 l26 -8 l-18 14 Z M66 46 l22 10 l-22 -2 Z M66 22 l24 -10 l-14 16 Z",
  "M50 98 C48 76 54 62 50 48 M50 76 C38 74 28 66 22 74 C30 84 42 84 50 76 Z M50 66 C62 64 70 56 78 62 C72 74 60 74 50 66 Z " +
    Array.from({ length: 12 }, (_, k) => {
      const c = Math.cos((k * Math.PI) / 6);
      const s = Math.sin((k * Math.PI) / 6);
      return `M${r(50 + 7 * c)} ${r(28 + 7 * s)} L${r(50 + 21 * c)} ${r(28 + 21 * s)} `;
    }).join("") + disc(50, 28, 7) + disc(50, 28, 22),
];

function Leaf({ k, x }: { k: number; x: number }) {
  const l = doorLeaf(x, TOP, W, H);
  return (
    <>
      <P f="wood" s="wood2" w={2} d={l.frame} />
      <P f="wood3" s="wood2" d={l.panels} />
      <P f="glass" s="wood2" d={l.glass} />
      <P s="wood2" w={5} d={l.bars} />
      <P f="wood3" s="wood2" w={1} d={l.beads} />
      <P s="wood2" w={1.8} d={l.carve} />
      <g transform={`translate(${r(l.big.x + 8)} ${r(l.big.y + 6)}) scale(${r(l.big.w - 16) / 100} ${r(l.big.h - 12) / 100})`}>
        <P s="wood2" w={1.8} d={SEASONS[k]} />
      </g>
    </>
  );
}

const SCALLOP = "M424 262 " + "q4 9 8 9 t8 -9 ".repeat(47);

export function PorchScene() {
  return (
    <svg viewBox="0 0 1600 600" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {/* mảng tối sau cửa, chừa trống ô cửa giữa để nhìn xuyên vào bàn thờ */}
      <path fillRule="evenodd" fill={tone("dark")} d={fbox(380, 200, 840, 240) + fbox(719, 314, 162, 112)} />
      <P f="wall" d={fbox(438, 262, 74, 178) + fbox(1088, 262, 74, 178)} />

      {/* xà, chấn song con tiện trên cửa */}
      <P s="wood3" w={7} d={Array.from({ length: 44 }, (_, k) => `M${r(X(520 + k * 13))} ${r(Y(284))} V${r(Y(306))} `).join("")} />
      <P f="wood3" s="wood2" w={1.2} d={Array.from({ length: 44 }, (_, k) => disc(r(X(520 + k * 13)), r(Y(295)), 7) + disc(r(X(520 + k * 13)), r(Y(288)), 4.5) + disc(r(X(520 + k * 13)), r(Y(302)), 4.5)).join("")} />
      <P f="wood" s="wood2" w={2} d={fbox(511, 276, 578, 8) + fbox(511, 306, 578, 8) + fbox(511, 426, 578, 14)} />
      <P s="wood2" w={2} d={`M${r(X(511))} ${r(Y(431))} H${r(X(1089))} M${r(X(511))} ${r(Y(435))} H${r(X(1089))}`} />

      {/* hai gian bên */}
      {[533, 907].flatMap((x, b) => Array.from({ length: 4 }, (_, k) => <Leaf key={`${b}-${k}`} k={k} x={X(x) + k * W} />))}

      {/* gian giữa: mỗi bên hai cánh, gấp về phía cột khi mở */}
      <g data-door="left" style={{ transformOrigin: `${r(X0)}px 0px` }}>
        <Leaf k={0} x={X0} />
        <Leaf k={1} x={X0 + W} />
      </g>
      <g data-door="right" style={{ transformOrigin: `${r(X0 + 4 * W)}px 0px` }}>
        <Leaf k={2} x={X0 + 2 * W} />
        <Leaf k={3} x={X0 + 3 * W} />
      </g>

      {/* cột, đá tảng */}
      <P f="wood" s="wood2" w={2} d={COLS.map((c) => fbox(c - 9, 270, 18, 168)).join("")} />
      <P s="wood3" w={6} o={0.7} d={COLS.map((c) => `M${r(X(c - 4))} ${r(Y(284))} V${r(Y(428))} `).join("")} />
      <P f="stone2" d={COLS.map((c) => `M${r(X(c - 14))} ${r(Y(440))} L${r(X(c - 10))} ${r(Y(430))} H${r(X(c + 10))} L${r(X(c + 14))} ${r(Y(440))} Z `).join("")} />

      {/* diềm mái, đầu bẩy chữ thọ */}
      <P f="roof" d={fbox(418, 180, 764, 82)} />
      <P f="wood2" d={fbox(428, 254, 744, 22)} />
      <P f="gold" s="wood2" w={2} d={COLS.map((c) => fbox(c - 8, 260, 16, 22)).join("")} />
      <g transform={`translate(${r(X(0))} ${r(Y(0))}) scale(${K})`}>
        <P f="roof2" w={0.6} d={SCALLOP} />
      </g>

      {/* nền đá, bậc tam cấp, sân */}
      <P f="stone" d={fbox(420, 440, 760, 60)} />
      <P s="stone2" w={3} d={`M${r(X(420))} ${r(Y(452))} H${r(X(1180))}`} />
      <P f="stone" w={2} d={fbox(664, 446, 272, 18) + fbox(654, 464, 292, 18) + fbox(644, 482, 312, 20)} />
      <P s="stone2" w={1.6} d={petals(r(X(668)), r(Y(462)), 24, 36, 34)} />
      <P f="tile" s={null} d={fbox(300, 502, 1000, 120)} />
      <P f="stone2" d={fbox(596, 462, 44, 46) + fbox(960, 462, 44, 46)} />
      <Lion x={r(X(618))} y={r(Y(462))} size={0.52 * K} />
      <Lion x={r(X(982))} y={r(Y(462))} size={0.52 * K} flip />
    </svg>
  );
}

import { Bonsai, Cloud, Lion, P, Pillar, TilePatterns, box, disc, doorLeaf, fret, tone } from "./parts";

const COLS = [520, 706, 894, 1080]; // tim bốn cột hiên
const EAVE = 262;
const FLOOR = 440;

const LEAVES = COLS.slice(0, 3).flatMap((c, b) => {
  const x0 = c + 13;
  const w = (COLS[b + 1] - 13 - x0) / 4;
  return Array.from({ length: 4 }, (_, k) => doorLeaf(x0 + k * w, 314, w, 112));
});
const all = (k: "frame" | "panels" | "glass" | "bars" | "beads" | "carve") => LEAVES.map((l) => l[k]).join("");

// Sân gạch đỏ: đường ngang giãn dần, đường dọc tụ về giữa.
const YARD = (() => {
  let d = "";
  for (let y = 512, g = 9; y < 600; g *= 1.32, y += g) d += `M0 ${y.toFixed(1)} H1600 `;
  for (let k = -16; k <= 16; k++) d += `M${800 + k * 62} 500 L${800 + k * 112} 600 `;
  return d;
})();

const SCALLOP = (() => {
  let d = "M424 262 ";
  for (let x = 424; x < 1176; x += 16) d += `q4 9 8 9 t8 -9 `;
  return d;
})();

const LINE = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/* Sân nhà thờ họ nhìn chính diện, dựng lại từ ảnh chụp. Trời tách riêng để trôi chậm hơn nhà khi máy quay tiến tới. */

/** Lớp xa: trời, mây, luỹ tre. */
export function FrontSky({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 1600 600" {...LINE}>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={tone("sky")} />
          <stop offset="1" stopColor="var(--sc-sky2)" />
        </linearGradient>
      </defs>
      <rect x={-200} y={-200} width={2000} height={1000} fill={`url(#${id}-sky)`} />

      {/* trời: sáng có mặt trời, tối có trăng sao */}
      <g className="bd-day">
        <circle cx={984} cy={56} r={26} fill="var(--sc-glow)" />
        <P s="gold" w={2} d={disc(984, 56, 26) + Array.from({ length: 16 }, (_, k) => {
          const a = (k * Math.PI) / 8;
          const r2 = k % 2 ? 43 : 49;
          return `M${(984 + 35 * Math.cos(a)).toFixed(1)} ${(56 + 35 * Math.sin(a)).toFixed(1)} L${(984 + r2 * Math.cos(a)).toFixed(1)} ${(56 + r2 * Math.sin(a)).toFixed(1)} `;
        }).join("")} />
      </g>
      <g className="bd-night">
        <P f="lamp" s="gold" d="M992 28 A28 28 0 1 0 992 82 A22 22 0 1 1 992 28 Z" />
        <g fill={tone("gold")}>
          {[[90, 60], [190, 130], [250, 40], [430, 70], [520, 34], [610, 90], [760, 46], [900, 40], [1070, 60], [1230, 40], [1370, 70], [1460, 130], [1540, 48]].map(([x, y], k) => (
            <circle key={k} cx={x} cy={y} r={k % 3 ? 1.6 : 2.6} />
          ))}
        </g>
      </g>
      <Cloud x={540} y={74} size={0.95} />
      <Cloud x={1420} y={150} size={0.8} slow />
      <Cloud x={180} y={120} size={1.05} slow />

      {/* cây xa, tường bao */}
      <P f="far" s={null} d="M-200 700 V300 C-150 240 -60 246 -30 300 C10 244 90 250 120 288 C150 232 230 236 252 292 C290 262 360 266 392 310 C430 280 500 290 520 330 H1080 C1100 290 1170 280 1208 310 C1240 266 1310 262 1350 296 C1370 244 1440 236 1476 292 C1510 250 1590 244 1630 300 C1660 246 1750 240 1800 300 V700 Z" />
      <P s="leaf2" w={2} d="M66 420 C70 330 78 250 104 168 M92 420 C98 330 116 260 146 196 M1532 420 C1530 330 1520 250 1494 172 M1506 420 C1500 340 1482 270 1452 204" />
      <P s="leaf2" w={2} d="M104 168 l22 10 M100 184 l-24 8 M94 210 l26 4 M88 236 l-22 10 M146 196 l22 12 M140 210 l-16 16 M130 236 l24 4 M1494 172 l-22 10 M1498 188 l24 8 M1506 214 l-26 4 M1512 240 l22 10 M1452 204 l-22 12 M1458 218 l16 16 M1470 246 l-24 4" />
    </svg>
  );
}

/** Lớp giữa: tường bao, sân gạch, nhà ba gian cửa bức bàn, đôi sư tử đá, hai trụ biểu, cây cảnh. */
export function FrontHouse({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 1600 600" {...LINE}>
      <TilePatterns id={id} />
      <P f="wall" d={box(-4, 378, 330, 124) + box(1274, 378, 330, 124)} />
      <P f="stone2" d="M-4 362 H330 L320 382 H-4 Z M1604 362 H1270 L1280 382 H1604 Z" />
      <P s="stone2" w={1.6} d={box(40, 400, 250, 78) + box(1310, 400, 250, 78) + fret(56, 453, 6, 28) + fret(1326, 453, 6, 28)} />

      {/* sân gạch */}
      <P f="tile" s={null} d="M0 500 H1600 V600 H0 Z" />
      <P s="tile2" w={1.2} d={YARD} />

      {/* nền nhà và tường hồi có vòm */}
      <P f="stone" d={box(420, FLOOR, 760, 60)} />
      <P s="stone2" w={1.2} d={"M420 452 H1180 " + Array.from({ length: 29 }, (_, k) => `M${432 + k * 25} 464 l8 -6 h10 l8 6 v14 l-8 6 h-10 l-8 -6 Z `).join("")} />
      <P f="wall" d={box(438, EAVE, 74, FLOOR - EAVE) + box(1088, EAVE, 74, FLOOR - EAVE)} />
      <P f="dark" s="stone2" w={3} d="M454 440 V336 C454 306 496 306 496 336 V440 Z M1104 440 V336 C1104 306 1146 306 1146 336 V440 Z" />

      {/* ba gian cửa bức bàn */}
      <P f="dark" s={null} d={box(511, 270, 578, 170)} />
      <P f="wood" d={box(511, 276, 578, 8) + box(511, 306, 578, 8) + box(511, 426, 578, 14)} />
      <P s="wood3" w={2} d={Array.from({ length: 44 }, (_, k) => `M${520 + k * 13} 284 v22 `).join("")} />
      <P f="wood" s="wood2" w={1} d={all("frame")} />
      <P f="wood3" s="wood2" w={0.8} d={all("panels")} />
      <g className="sc-window">
        <P f="glass" s="wood2" w={0.8} d={all("glass")} />
      </g>
      <P s="wood2" w={1.5} d={all("bars")} />
      <P s="wood2" w={0.7} d={all("carve")} />
      <P f="wood" d={COLS.map((c) => box(c - 9, 270, 18, 168)).join("")} />
      <P f="stone2" d={COLS.map((c) => `M${c - 14} 440 L${c - 10} 430 H${c + 10} L${c + 14} 440 Z `).join("")} />

      {/* mái ngói */}
      <P f="wood2" d="M428 254 H1172 V276 H428 Z" />
      <P f="gold" s="wood2" w={1} d={COLS.map((c) => box(c - 8, 260, 16, 22)).join("")} />
      <P f="roof" d="M486 146 H1114 C1128 190 1150 228 1182 262 H418 C450 228 472 190 486 146 Z" />
      <path d="M486 146 H1114 C1128 190 1150 228 1182 262 H418 C450 228 472 190 486 146 Z" fill={`url(#${id}-tiles)`} />
      <P f="roof2" d={SCALLOP} />
      {/* bờ nóc hoa chanh, đấu giật cấp hai đầu hồi, mặt nguyệt */}
      <P f="stone2" d="M480 126 H1120 V150 H1134 V178 H1148 V206 H1162 V236 H1178 L1192 264 H1182 C1150 228 1128 190 1114 146 H486 C472 190 450 228 418 264 H408 L422 236 H438 V206 H452 V178 H466 V150 H480 Z" />
      <P f="stone" d={box(492, 128, 616, 18)} />
      <P s="stone2" w={1.2} d={Array.from({ length: 44 }, (_, k) => `M${494 + k * 14} 137 l7 -7 l7 7 l-7 7 Z `).join("")} />
      <P f="stone" d="M468 126 V104 H462 V96 H508 V104 H502 V126 Z M1132 126 V104 H1138 V96 H1092 V104 H1098 V126 Z" />
      <P f="stone" d="M508 126 V106 C524 100 534 108 530 118 C540 110 556 112 560 126 Z M1092 126 V106 C1076 100 1066 108 1070 118 C1060 110 1044 112 1040 126 Z" />
      <P f="stone" d="M722 128 C716 112 730 104 742 110 C752 96 768 92 780 96 H820 C832 92 848 96 858 110 C870 104 884 112 878 128 Z" />
      <P f="gold" s="gold2" d={disc(800, 106, 17)} />
      <P s="gold2" w={1.4} d="M800 84 q-7 -8 0 -18 q7 10 0 18 M782 92 q-10 -4 -10 -14 q10 2 13 11 M818 92 q10 -4 10 -14 q-10 2 -13 11 M792 106 q4 -8 8 0 t8 0" />

      {/* bậc tam cấp */}
      <P f="stone" d={box(664, 446, 272, 18)} />
      <P f="stone" d={box(654, 464, 292, 18)} />
      <P f="stone" d={box(644, 482, 312, 20)} />
      <P s="stone2" w={2} d="M664 462 H936 M654 480 H946 M644 499 H956" />

      <P f="stone2" d={box(596, 462, 44, 46) + box(960, 462, 44, 46)} />
      <Lion x={618} y={462} size={0.52} />
      <Lion x={982} y={462} size={0.52} flip />

      {/* hai chậu cây, hai trụ biểu có câu đối: cùng đứng trên sân với nhà nên nằm chung một lớp */}
      <Bonsai x={476} y={548} size={0.72} />
      <Bonsai x={1124} y={548} size={0.72} flip />

      <Pillar x={344} y={536} text="水流萬派溯從源" />
      <Pillar x={1256} y={536} text="木出千枝由有本" />
    </svg>
  );
}

/** Quầng đèn hắt ra sân ban đêm. Tách riêng để tắt dần thật chậm khi máy quay tới gần cửa. */
export function FrontGlow({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 1600 600" {...LINE}>
      <defs>
        <radialGradient id={`${id}-warm`}>
          <stop offset="0" stopColor="var(--sc-glow)" stopOpacity={0.75} />
          <stop offset="1" stopColor="var(--sc-glow)" stopOpacity={0} />
        </radialGradient>
      </defs>
      <ellipse cx={800} cy={380} rx={330} ry={110} fill={`url(#${id}-warm)`} className="bd-night sc-breath" />
    </svg>
  );
}

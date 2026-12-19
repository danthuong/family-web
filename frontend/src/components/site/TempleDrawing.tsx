/**
 * Nhà thờ họ vẽ nét mực: mái hai tầng, đầu đao, lưỡng long chầu nguyệt, trụ biểu,
 * cây đa, khóm tre. Tự vẽ dần một lần (CSS .temple-line), màu theo currentColor.
 * Dùng làm nền khung cây và tấm bên trái trang đăng nhập.
 */

type Stroke = { d: string; w?: number; o?: number };

// Thứ tự vẽ: đất → nền nhà → cột → mái → bờ nóc → trụ biểu → cây → mây.
const GROUPS: Stroke[][] = [
  // đồi xa và mặt đất
  [
    { d: "M0 300 C120 262 220 250 330 280 S520 300 600 276 S820 232 950 262 S1120 300 1200 270", o: 0.45 },
    { d: "M40 372 H1160" },
    { d: "M120 384 H420 M780 384 H1080", o: 0.6 },
    { d: "M548 372 L508 400 M652 372 L692 400", o: 0.6 },
  ],
  // nền nhà, bậc tam cấp
  [
    { d: "M340 372 V354 H860 V372" },
    { d: "M540 372 V364 H660 V372 M552 364 V358 H648 V364" },
  ],
  // cột, xà, cửa bức bàn, cửa sổ chấn song
  [
    { d: "M380 354 V262 M460 354 V262 M540 354 V262 M660 354 V262 M740 354 V262 M820 354 V262" },
    { d: "M372 262 H828 M372 270 H828" },
    { d: "M570 270 V354 M600 270 V354 M630 270 V354 M540 300 H660", o: 0.7 },
    {
      d:
        "M394 288 H446 V332 H394 Z M407 288 V332 M420 288 V332 M433 288 V332 " +
        "M474 288 H526 V332 H474 Z M487 288 V332 M500 288 V332 M513 288 V332 " +
        "M674 288 H726 V332 H674 Z M687 288 V332 M700 288 V332 M713 288 V332 " +
        "M754 288 H806 V332 H754 Z M767 288 V332 M780 288 V332 M793 288 V332",
      o: 0.7,
    },
  ],
  // mái dưới (đầu đao cong vút) và ngói
  [
    { d: "M296 226 Q320 256 372 258 L828 258 Q880 256 904 226", w: 1.6 },
    { d: "M296 226 C288 220 290 210 300 207 M904 226 C912 220 910 210 900 207", w: 1.6 },
    { d: "M318 244 Q360 226 418 212 H782 Q840 226 882 244" },
    {
      d: Array.from({ length: 16 }, (_, i) => `M${440 + i * 21} 216 V252`).join(" "),
      o: 0.35,
    },
  ],
  // tường hồi, hoành phi, mái trên
  [
    { d: "M430 192 V212 M770 192 V212" },
    { d: "M568 196 H632 V208 H568 Z", o: 0.8 },
    { d: "M404 172 Q424 190 466 192 L734 192 Q776 190 796 172", w: 1.6 },
    { d: "M404 172 C398 166 400 158 408 156 M796 172 C802 166 800 158 792 156", w: 1.6 },
    { d: "M418 184 Q460 160 500 140 M782 184 Q740 160 700 140" },
    {
      d: Array.from({ length: 9 }, (_, i) => `M${516 + i * 21} 146 V186`).join(" "),
      o: 0.35,
    },
  ],
  // bờ nóc, đầu kìm, lưỡng long chầu nguyệt
  [
    { d: "M492 140 H708 M492 134 H708", w: 1.6 },
    { d: "M492 140 C478 140 474 126 484 120 C492 116 498 124 492 128 M708 140 C722 140 726 126 716 120 C708 116 702 124 708 128" },
    { d: "M520 134 C536 118 552 132 566 120 S582 112 588 118 M680 134 C664 118 648 132 634 120 S618 112 612 118" },
    { d: "M610 116 A10 10 0 1 1 590 116 A10 10 0 1 1 610 116 Z" },
  ],
  // trụ biểu và tường bao
  [
    {
      d:
        "M189 372 V214 H211 V372 M183 214 H217 M192 206 H208 V196 H192 Z M200 196 V184 M189 240 H211 M189 336 H211 M183 372 V362 H217 V372 " +
        "M989 372 V214 H1011 V372 M983 214 H1017 M992 206 H1008 V196 H992 Z M1000 196 V184 M989 240 H1011 M989 336 H1011 M983 372 V362 H1017 V372",
    },
    { d: "M204 180 A4 4 0 1 1 196 180 A4 4 0 1 1 204 180 Z M1004 180 A4 4 0 1 1 996 180 A4 4 0 1 1 1004 180 Z" },
    { d: "M211 340 H340 M211 346 H340 M860 340 H989 M860 346 H989", o: 0.7 },
  ],
  // cây đa bên trái, khóm tre bên phải
  [
    { d: "M96 372 C100 330 92 300 100 270 M100 300 C88 290 80 292 72 282" },
    { d: "M40 268 C22 244 44 214 72 222 C80 192 128 186 140 212 C168 204 190 236 170 258 C180 280 140 290 120 276 C100 292 56 290 40 268 Z" },
    { d: "M1110 372 C1112 300 1116 240 1124 180 M1130 372 C1134 290 1140 230 1152 170 M1146 372 C1150 310 1160 260 1176 214" },
    {
      d: "M1124 200 l-18 8 M1124 200 l14 -12 M1152 186 l20 4 M1152 186 l-10 -16 M1176 228 l16 6 M1140 240 l-16 10 M1118 250 l-18 -4 M1160 262 l18 -8",
      o: 0.8,
    },
  ],
  // mây cuộn
  [
    { d: "M220 118 C220 104 238 100 246 110 C250 96 274 96 276 112 C290 110 296 124 284 128 H222 C214 128 214 120 220 118 Z M246 110 C248 118 258 118 258 112", o: 0.6 },
    { d: "M900 92 C900 80 914 76 920 84 C924 72 944 72 946 86 C958 84 962 96 952 100 H902 C896 100 896 94 900 92 Z M920 84 C922 90 930 90 930 86", o: 0.6 },
  ],
];

// Khối mái tô rất nhạt để toà nhà có thể khối, hiện sau khi vẽ nét xong.
const FILLS =
  "M296 226 Q320 256 372 258 L828 258 Q880 256 904 226 L882 244 Q840 226 782 212 H418 Q360 226 318 244 Z " +
  "M404 172 Q424 190 466 192 L734 192 Q776 190 796 172 L782 184 Q740 160 700 140 H500 Q460 160 418 184 Z";

export function TempleDrawing({ className, style }: { className?: string; style?: React.CSSProperties }) {
  let i = 0;
  return (
    <svg
      viewBox="0 0 1200 400"
      preserveAspectRatio="xMidYMax meet"
      className={className}
      style={style}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {/* Bầu trời: ban ngày mặt trời, ban đêm trăng và sao (theo giao diện sáng / tối). */}
      <g className="temple-sky" stroke="currentColor" strokeWidth={1.25}>
        <g className="bd-day">
          <circle cx={1060} cy={70} r={20} />
          <path d={Array.from({ length: 12 }, (_, k) => { const a = (k * Math.PI) / 6; return `M${(1060 + 28 * Math.cos(a)).toFixed(1)} ${(70 + 28 * Math.sin(a)).toFixed(1)} L${(1060 + 37 * Math.cos(a)).toFixed(1)} ${(70 + 37 * Math.sin(a)).toFixed(1)}`; }).join(" ")} />
        </g>
        <g className="bd-night">
          <path d="M1066 50 A20 20 0 1 0 1066 90 A15 15 0 1 1 1066 50 Z" fill="currentColor" fillOpacity={0.15} />
          {[[980, 40], [1120, 110], [860, 60], [1150, 40], [700, 50], [420, 70], [140, 90], [330, 40]].map(([x, y], k) => (
            <circle key={k} cx={x} cy={y} r={k % 2 ? 1.6 : 2.2} fill="currentColor" stroke="none" />
          ))}
          <path d="M1010 92 V104 M1004 98 H1016 M560 30 V42 M554 36 H566" />
        </g>
      </g>
      <path d={FILLS} className="temple-fill" />
      {GROUPS.map((group, g) =>
        group.map((s, k) => (
          <path
            key={`${g}-${k}`}
            d={s.d}
            pathLength={1}
            className="temple-line"
            strokeWidth={s.w ?? 1.25}
            strokeOpacity={s.o ?? 1}
            style={{ "--i": i++ } as React.CSSProperties}
          />
        )),
      )}
    </svg>
  );
}

import { Ancestor } from "./Ancestor";
import { Lotus, P, TilePatterns, box, fret, petals, tone } from "./parts";

// Đưa toạ độ của ảnh tượng về khung 1600×600: giữa tượng nằm ở x = 800.
const S = 0.72;
const PLACE = `translate(${800 - 632 * S} ${46 - 85 * S}) scale(${S})`;

/** Bàn thờ cụ Tổ: tường gạch son, tượng trên ngai, bát hương toả khói, sen và đèn sen hai bên. */
export function AltarScene({ id, crop }: { id: string; crop?: string }) {
  return (
    <svg viewBox={crop ?? "0 0 1600 600"} preserveAspectRatio="xMidYMid slice" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <TilePatterns id={id} />
      <defs>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor="var(--sc-glow)" stopOpacity={0.95} />
          <stop offset="0.5" stopColor="var(--sc-glow)" stopOpacity={0.4} />
          <stop offset="1" stopColor="var(--sc-glow)" stopOpacity={0} />
        </radialGradient>
      </defs>
      <rect x={-300} y={-160} width={2200} height={920} fill={tone("brick")} />
      <rect x={-300} y={-160} width={2200} height={920} fill={`url(#${id}-brick)`} />
      {/* rui mè trên mái */}
      <P f="wood2" d={box(-300, -160, 2200, 196)} />
      <P f="roof" s="wood2" d={Array.from({ length: 27 }, (_, k) => `M${k * 62 - 10} 0 h26 l-8 30 h-26 Z `).join("")} />
      <P f="wood" d={box(-300, 34, 2200, 12)} />
      <ellipse cx={800} cy={230} rx={430} ry={330} fill={`url(#${id}-glow)`} className="sc-breath" />

      {/* nền nhà */}
      <P f="tile" d={box(-300, 612, 2200, 180)} />
      <P s="tile2" w={1.2} d={"M-300 634 H1900 M-300 668 H1900 M-300 716 H1900 " + Array.from({ length: 25 }, (_, k) => `M${800 + (k - 12) * 88} 612 L${800 + (k - 12) * 128} 792 `).join("")} />
      <P f="wood" d={box(-300, 600, 2200, 12)} />

      {/* màn đỏ hai bên */}
      {[1, -1].map((m) => (
        <g key={m} transform={m === 1 ? undefined : "translate(1600 0) scale(-1 1)"}>
          <P f="cape" s="robe2" d="M-300 44 H214 C210 170 176 270 92 326 C116 420 112 520 90 760 H-300 Z" />
          <P s="robe2" w={1.6} o={0.6} d="M40 46 C44 170 40 260 24 330 C34 430 34 520 28 600 M92 46 C94 160 80 250 48 322 C68 420 72 520 62 600 M146 46 C142 160 116 250 70 320 M186 46 C178 160 146 250 86 318" />
          <P f="gold" s="gold2" d="M10 316 C40 330 70 332 98 318 L100 336 C70 350 38 348 8 334 Z M52 342 h12 l5 40 h-22 Z" />
          {/* câu đối sơn son thếp vàng */}
          <P f="robe" s="gold" w={3} d={box(296, 92, 58, 336)} />
          <P s="gold" w={1.2} d={box(304, 100, 42, 320)} />
          <text className="sc-han" textAnchor="middle" fontSize={32} fill={tone("gold")} transform={m === 1 ? undefined : "translate(650 0) scale(-1 1)"}>
            {[...(m === 1 ? "水流萬派溯從源" : "木出千枝由有本")].map((c, k) => (
              <tspan key={k} x={325} y={138 + k * 44}>
                {c}
              </tspan>
            ))}
          </text>
        </g>
      ))}

      <g transform={PLACE}>
        <Ancestor />
        {/* án thờ chạm vàng */}
        <P f="wood2" s="gold2" d={box(300, 742, 664, 162)} />
        <P f="gold" s="gold2" d={box(280, 728, 704, 16)} />
        <P f="gold" s="gold2" d={box(452, 684, 368, 46)} />
        <P s="gold2" w={2} d={petals(460, 726, 16, 22, 34)} />
        <P s="gold" w={2} d={fret(326, 806, 19, 24) + "M312 768 H952 M312 820 H952"} />
        {/* chân án */}
        <P f="wood2" s="gold2" d="M300 900 H372 C366 912 356 916 350 930 H306 Z M964 900 H892 C898 912 908 916 914 930 H958 Z" />
        {/* bát hương sứ đặt trên mặt án, ba nén hương */}
        <g transform="translate(632 742) scale(0.82) translate(-632 -846)">
          <P s="lamp" w={3.4} d="M632 772 V676 M616 772 L608 686 M648 772 L656 686" />
          <circle cx={632} cy={674} r={3.4} className="sc-ember" />
          <circle cx={608} cy={684} r={3.4} className="sc-ember" />
          <circle cx={656} cy={684} r={3.4} className="sc-ember" />
          <P f="lion" d="M568 770 H696 C700 806 684 836 664 846 H600 C580 836 564 806 568 770 Z" />
          <P f="lion2" d={box(562, 762, 140, 12)} />
          <P s="wood3" w={2} d={fret(594, 812, 5, 12) + "M590 822 H674"} />
        </g>
        {/* hai chân nến */}
        {[372, 892].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <P f="gold" s="gold2" d="M-20 740 H20 L8 726 V672 H18 V662 H-18 V672 H-8 V726 Z" />
            <P f="cape" s="robe2" d={box(-9, 606, 18, 56)} />
            <g className="sc-flame" style={{ transformOrigin: "0px 604px" }}>
              <path d="M0 604 C-12 594 -8 580 0 562 C8 580 12 594 0 604 Z" fill="var(--sc-glow)" stroke={tone("gold2")} strokeWidth={1.4} />
            </g>
          </g>
        ))}
      </g>

      {/* khói hương: từng làn bay lên rồi tan */}
      <g stroke="var(--sc-smoke)" strokeWidth={8}>
        {["M800 414 C788 386 812 364 800 336 C790 312 808 294 800 270", "M786 420 C776 396 796 376 786 350 C778 328 794 312 788 292", "M814 420 C826 396 804 374 816 348 C824 328 806 310 814 290"].map((d, k) => (
          <g key={k} className="sc-smoke" style={{ "--k": k } as React.CSSProperties}>
            <path d={d} />
          </g>
        ))}
      </g>

      {/* hai chậu gốm men lam cắm sen, đứng trên nền hai bên án */}
      {[1, -1].map((m) => (
        <g key={m} transform={m === 1 ? undefined : "translate(1600 0) scale(-1 1)"}>
          <ellipse cx={452} cy={430} rx={130} ry={110} fill={`url(#${id}-glow)`} className="sc-breath" />
          <ellipse cx={452} cy={656} rx={84} ry={9} fill={tone("dark")} opacity={0.35} />
          {/* cuống: tất cả toả ra từ miệng chậu */}
          <P s="gold2" w={3} d="M450 540 C452 500 446 460 450 412 M462 540 C468 516 498 500 510 470 M438 540 C434 516 402 508 392 478" />
          <P s="leaf2" w={3.4} d="M470 540 C474 504 494 470 488 436 M430 540 C424 500 414 460 420 430 M476 542 C492 530 520 528 528 516 M426 542 C410 530 384 532 374 520" />
          <Lotus lamp x={450} y={410} size={0.78} />
          <Lotus lamp x={512} y={472} size={0.62} />
          <Lotus lamp x={390} y={480} size={0.62} />
          <P f="lotus" s="robe" d="M488 440 C476 428 478 410 490 396 C502 410 502 428 488 440 Z M420 434 C410 424 410 408 420 396 C430 408 430 424 420 434 Z" />
          {/* lá sen xoè hai bên */}
          <P f="leaf" s="leaf2" d="M340 520 C348 502 392 498 408 516 C400 534 352 538 340 520 Z M496 516 C510 498 554 500 562 518 C552 536 506 534 496 516 Z" />
          <P s="leaf2" w={1.2} d="M374 518 L346 519 M374 518 L364 506 M374 518 L392 508 M374 518 L370 531 M528 517 L556 518 M528 517 L538 505 M528 517 L510 508 M528 517 L532 530" />
          {/* chậu Chu Đậu */}
          <P f="wood3" s="wood2" d="M402 648 H502 L510 660 H394 Z" />
          <P f="lion" s="blue" w={1.8} d="M396 546 C386 588 410 630 424 648 H480 C494 630 518 588 508 546 Z" />
          <P s="blue" w={2} d={"M394 560 H510 M414 632 H490 " + petals(418, 632, 4, 17, 16)} />
          <P s="blue" w={2.2} d="M404 592 C414 574 430 574 436 588 C442 602 428 608 424 598 M436 588 C446 572 462 574 466 588 C472 602 458 608 454 598 M466 588 C476 572 492 576 498 592" />
          <P f="lion" s="blue" w={1.8} d={box(386, 536, 132, 12)} />
          {/* sen hồng ngả trên miệng chậu */}
          <Lotus x={416} y={546} size={0.74} />
          <Lotus x={492} y={548} size={0.76} />
          <Lotus x={454} y={540} size={0.8} />
        </g>
      ))}
    </svg>
  );
}

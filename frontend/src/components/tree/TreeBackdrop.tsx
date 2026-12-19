"use client";

import { useViewport } from "@xyflow/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { TempleDrawing } from "@/components/site/TempleDrawing";
import {
  OnScreen,
  SPECIALTIES,
  Scenery,
  SpecialtyLegend,
  SpecialtySpot,
} from "@/components/tree/MapArt";
import { HP_MAP, VN_MAP, geo, type MapProj } from "@/components/tree/vnMap";

/**
 * Nền khung cây đi theo mức zoom, như máy quay hạ dần từ trên cao:
 *   thu nhỏ hết cỡ → bản đồ Việt Nam, con dấu son đánh dấu quê;
 *   phóng dần → bay vào Hải Phòng (gồm Hải Dương cũ) và các tỉnh quanh đó, kèm đặc sản Hải Dương;
 *   phóng tiếp → nhà thờ họ.
 * Mỗi tầng phóng to quanh điểm đích rồi mờ đi, tầng sau hiện ra từ nhỏ tới vừa.
 * Mỗi tầng tự vẽ nét một lần, lúc nó xuất hiện lần đầu.
 */

// Mốc zoom (thang log) tính theo mức thu nhỏ tối đa (cả cây vừa khít khung):
// thu nhỏ hết cỡ chỉ thấy bản đồ nước, giữa chặng thấy tỉnh, phóng to thấy nhà thờ.
function zoomStops(minZoom: number) {
  const country = Math.min(minZoom, 0.6);
  const home = Math.min(1.2, Math.max(0.7, country * 2.5));
  return { country, province: Math.sqrt(country * home), home };
}
// Mỗi chặng bay, tầng cũ phóng to bấy nhiêu lần trước khi biến mất.
const FLY_1 = 8;
const FLY_2 = 5;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const progress = (z: number, from: number, to: number) =>
  smooth(
    clamp01((Math.log(z) - Math.log(from)) / (Math.log(to) - Math.log(from))),
  );
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Pt = { x: number; y: number };
type Vp = { x: number; y: number; zoom: number };

/**
 * Chế độ "nền đi theo cây": tâm cảnh nền bám vào một điểm trên cây (toạ độ của cây).
 * Người dùng kéo / cuộn → điểm đó đi theo cây, nền trượt theo.
 * Máy tự di chuyển (nút phóng to, tới chỗ tôi…) → giữ nguyên độ lệch của nền để không giật;
 * "Vừa màn hình" thì đưa nền về giữa.
 */
export function createBackdropAnchor() {
  let point: Pt | null = null;
  let last: Vp | null = null;
  let recenter = true;
  const subs = new Set<() => void>();
  const set = (p: Pt) => {
    point = p;
    subs.forEach((f) => f());
  };
  return {
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
    get: () => point,
    /** Lần tự di chuyển kế tiếp đưa nền về giữa. */
    recenter() {
      recenter = true;
    },
    move(vp: Vp, byUser: boolean, w: number, h: number) {
      if (!byUser || !point) {
        const keep = !recenter && point && last;
        const d = keep
          ? {
              x: point!.x * last!.zoom + last!.x - w / 2,
              y: point!.y * last!.zoom + last!.y - h / 2,
            }
          : { x: 0, y: 0 };
        set({
          x: (w / 2 + d.x - vp.x) / vp.zoom,
          y: (h / 2 + d.y - vp.y) / vp.zoom,
        });
      }
      last = vp;
    },
    end(byUser: boolean) {
      if (!byUser) recenter = false;
    },
  };
}
export type BackdropAnchor = ReturnType<typeof createBackdropAnchor>;

export function TreeBackdrop({
  minZoom,
  anchored,
  anchor,
}: {
  minZoom: number;
  anchored: boolean;
  anchor: BackdropAnchor;
}) {
  const { x, y, zoom } = useViewport();
  const point = useSyncExternalStore(anchor.subscribe, anchor.get, anchor.get);
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drawn, setDrawn] = useState({
    country: false,
    province: false,
    home: false,
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setSize({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stops = zoomStops(minZoom);
  const a = progress(zoom, stops.country, stops.province); // nước → tỉnh
  const b = progress(zoom, stops.province, stops.home); // tỉnh → nhà thờ
  const op = { country: 1 - a, province: a * (1 - b), home: b };
  // Chữ và hình trang trí chỉ hiện khi tấm bản đồ đã ổn định, để lúc đang bay không bị chồng chữ.
  const detail = {
    country: 1 - clamp01((a - 0.12) / 0.25),
    province: clamp01((a - 0.62) / 0.3) * (1 - clamp01((b - 0.08) / 0.3)),
  };

  // Đánh dấu tầng đã xuất hiện (cập nhật ngay khi render, theo mẫu "điều chỉnh state theo props" của React).
  const seen = {
    country: drawn.country || op.country > 0.15,
    province: drawn.province || op.province > 0.15,
    home: drawn.home || op.home > 0.15,
  };
  if (
    seen.country !== drawn.country ||
    seen.province !== drawn.province ||
    seen.home !== drawn.home
  )
    setDrawn(seen);

  const { w, h } = size;
  // Nền đi theo cây: dời cả cảnh theo điểm neo. Ghim nền: nhà thờ chỉ trôi nhẹ khi kéo cây.
  const shift =
    anchored && point
      ? { x: point.x * zoom + x - w / 2, y: point.y * zoom + y - h / 2 }
      : { x: 0, y: 0 };
  const drift = anchored ? 0 : 48 * Math.tanh(x / 2400);
  const templeW = Math.max(880, Math.min(1320, w));
  const door: Pt = { x: w / 2 + drift, y: h - (92 * templeW) / 1200 };

  // Vị trí "vừa khung" của hai tấm bản đồ, và điểm đích của từng tấm trên màn hình.
  const fitC = Math.min((w * 0.9) / VN_MAP.w, (h * 0.88) / VN_MAP.h);
  const offC: Pt = {
    x: (w - VN_MAP.w * fitC) / 2,
    y: (h - VN_MAP.h * fitC) / 2,
  };
  const tC: Pt = {
    x: offC.x + VN_MAP.target.x * fitC,
    y: offC.y + VN_MAP.target.y * fitC,
  };
  const fitP = Math.min((w * 0.94) / HP_MAP.w, (h * 0.84) / HP_MAP.h);
  const offP: Pt = {
    x: (w - HP_MAP.w * fitP) / 2,
    y: (h - HP_MAP.h * fitP) / 2,
  };
  const tP: Pt = {
    x: offP.x + HP_MAP.target.x * fitP,
    y: offP.y + HP_MAP.target.y * fitP,
  };

  // Tâm ống kính trôi từ đích tầng này sang đích tầng kế tiếp.
  const focus: Pt =
    b > 0
      ? { x: lerp(tP.x, door.x, b), y: lerp(tP.y, door.y, b) }
      : { x: lerp(tC.x, tP.x, a), y: lerp(tC.y, tP.y, a) };
  const sC = fitC * Math.pow(FLY_1, a);
  const sP = fitP * Math.pow(FLY_1, a - 1) * Math.pow(FLY_2, b);
  const sT = Math.pow(FLY_2, b - 1);

  const place = (target: Pt, s: number) =>
    `translate(${focus.x - target.x * s} ${focus.y - target.y * s}) scale(${s})`;

  return (
    <div
      ref={ref}
      aria-hidden
      className="tree-backdrop pointer-events-none absolute inset-0 overflow-hidden"
    >
      {op.home > 0.01 && (
        <div
          className="tree-backdrop-ground absolute inset-x-0 bottom-0 h-2/5"
          style={{ opacity: op.home }}
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          transform: `translate(${shift.x.toFixed(1)}px, ${shift.y.toFixed(1)}px)`,
        }}
      >
        {w > 0 && (
          <svg
            className="absolute inset-0 size-full overflow-visible"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {op.country > 0.01 && (
              <g
                transform={place(VN_MAP.target, sC)}
                opacity={op.country}
                className={`bd-layer ${drawn.country ? "drawn" : ""}`}
              >
                <CountryMap scale={sC} detail={detail.country} />
              </g>
            )}
            {op.province > 0.01 && (
              <g
                transform={place(HP_MAP.target, sP)}
                opacity={op.province}
                className={`bd-layer ${drawn.province ? "drawn" : ""}`}
              >
                <ProvinceMap scale={sP} detail={detail.province} />
              </g>
            )}
          </svg>
        )}
        {op.home > 0.01 && (
          <div
            className={`bd-layer absolute inset-0 ${drawn.home ? "drawn" : ""}`}
            style={{ opacity: op.home }}
          >
            <TempleDrawing
              className="absolute bottom-0 left-1/2 w-[max(880px,min(1320px,100%))]"
              style={{
                transform: `translateX(calc(-50% + ${drift.toFixed(1)}px)) scale(${sT.toFixed(4)})`,
                transformOrigin: "50% 77%",
              }}
            />
          </div>
        )}
      </div>
      {op.province * detail.province > 0.01 && (
        <SpecialtyLegend opacity={op.province * detail.province} />
      )}
    </div>
  );
}

/** Nét và chữ giữ nguyên độ dày trên màn hình dù tấm bản đồ đang phóng to bao nhiêu. */
function CountryMap({ scale, detail }: { scale: number; detail: number }) {
  const px = (v: number) => v / scale;
  const { target, proj } = VN_MAP;
  return (
    <>
      <path
        d={VN_MAP.provinces}
        pathLength={1}
        className="temple-line"
        strokeWidth={px(0.7)}
        strokeOpacity={0.5}
        style={{ "--i": 4 } as React.CSSProperties}
      />
      <path
        d={VN_MAP.outline}
        pathLength={1}
        className="temple-line"
        strokeWidth={px(1.4)}
        style={{ "--i": 0 } as React.CSSProperties}
      />
      <Islands pts={VN_MAP.hoangSa} r={px(2.2)} />
      <Islands pts={VN_MAP.truongSa} r={px(2.2)} />
      {detail > 0.01 && (
        <g opacity={detail}>
          <Decor proj={proj} scale={scale} items={COUNTRY_DECOR} />
          <MapLabel
            x={VN_MAP.hoangSa[0][0] + px(14)}
            y={VN_MAP.hoangSa[0][1] - px(14)}
            size={px(13)}
          >
            Hoàng Sa
          </MapLabel>
          <MapLabel
            x={VN_MAP.truongSa[0][0] - px(20)}
            y={VN_MAP.truongSa[0][1] - px(18)}
            size={px(13)}
          >
            Trường Sa
          </MapLabel>
          <MapLabel
            x={geo(proj, 111.2, 13.2)[0]}
            y={geo(proj, 111.2, 13.2)[1]}
            size={px(13)}
            opacity={0.6}
          >
            Biển Đông
          </MapLabel>
          <MapLabel
            x={geo(proj, 108.2, 20.1)[0]}
            y={geo(proj, 108.2, 20.1)[1]}
            size={px(11)}
            opacity={0.55}
          >
            Vịnh Bắc Bộ
          </MapLabel>
          <MapLabel
            x={target.x + px(16)}
            y={target.y + px(5)}
            size={px(14)}
            weight={600}
            anchor="start"
          >
            Hải Phòng
          </MapLabel>
        </g>
      )}
      <Seal x={target.x} y={target.y} size={px(12)} />
    </>
  );
}

function ProvinceMap({ scale, detail }: { scale: number; detail: number }) {
  const px = (v: number) => v / scale;
  const { target, proj } = HP_MAP;
  return (
    <>
      <defs>
        <radialGradient id="hp-fade">
          <stop offset="62%" stopColor="#fff" />
          <stop offset="100%" stopColor="#000" />
        </radialGradient>
        <mask
          id="hp-mask"
          maskUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={HP_MAP.w}
          height={HP_MAP.h}
        >
          <rect width={HP_MAP.w} height={HP_MAP.h} fill="url(#hp-fade)" />
        </mask>
      </defs>
      {/* Ranh giới và bờ biển các tỉnh quanh đó mờ dần ra mép, không cắt cụt. */}
      <g mask="url(#hp-mask)">
        <path
          d={HP_MAP.neighbors}
          pathLength={1}
          className="temple-line"
          strokeWidth={px(0.9)}
          strokeOpacity={0.6}
          style={{ "--i": 3 } as React.CSSProperties}
        />
      </g>
      <path d={HP_MAP.outline} className="temple-fill" />
      <path
        d={HP_MAP.outline}
        pathLength={1}
        className="temple-line"
        strokeWidth={px(1.6)}
        style={{ "--i": 0 } as React.CSSProperties}
      />
      <path
        d={HP_MAP.oldHaiDuong}
        className="bd-fade"
        stroke="currentColor"
        strokeWidth={px(1)}
        strokeDasharray={`${px(3)} ${px(4)}`}
        opacity={0.7}
      />
      {detail > 0.01 && (
        <g opacity={detail}>
          <g mask="url(#hp-mask)">
            <Decor proj={proj} scale={scale} items={PROVINCE_DECOR} />
          </g>
          {HP_MAP.labels.map((l) => (
            <MapLabel key={l.name} x={l.x} y={l.y} size={px(13)} opacity={0.7}>
              {l.name}
            </MapLabel>
          ))}
          <MapLabel
            x={HP_MAP.label.x}
            y={HP_MAP.label.y}
            size={px(22)}
            weight={600}
          >
            Hải Phòng
          </MapLabel>
          <MapLabel
            x={geo(proj, 107.08, 20.22)[0]}
            y={geo(proj, 107.08, 20.22)[1]}
            size={px(12)}
            opacity={0.6}
          >
            Vịnh Bắc Bộ
          </MapLabel>
          {SPECIALTIES.map((s, i) => {
            const [sx, sy] = geo(proj, s.lon, s.lat);
            return (
              <OnScreen key={s.key} x={sx} y={sy} scale={scale}>
                <SpecialtySpot n={i + 1} nudge={s.nudge} />
              </OnScreen>
            );
          })}
          <MapLabel
            x={target.x}
            y={target.y + px(26)}
            size={px(12)}
            weight={600}
            opacity={0.9}
          >
            Hải Dương cũ
          </MapLabel>
        </g>
      )}
      <Seal x={target.x} y={target.y} size={px(14)} />
    </>
  );
}

type DecorItem = {
  kind: Parameters<typeof Scenery>[0]["kind"];
  lon: number;
  lat: number;
  size?: number;
  flip?: boolean;
};

// Cảnh vật đặt theo kinh/vĩ độ, kích thước theo pixel màn hình.
const COUNTRY_DECOR: DecorItem[] = [
  { kind: "sun", lon: 112.6, lat: 22.2, size: 1.1 },
  { kind: "stars", lon: 110.4, lat: 20.6 },
  { kind: "stars", lon: 113.8, lat: 16.9, size: 0.9 },
  { kind: "stars", lon: 104.0, lat: 16.0, size: 0.8 },
  { kind: "stars", lon: 113.4, lat: 12.6, size: 0.8 },
  { kind: "cloud", lon: 110.2, lat: 21.9, size: 0.9 },
  { kind: "cloud", lon: 113.6, lat: 19.4, size: 0.7, flip: true },
  { kind: "cloud", lon: 103.2, lat: 17.6, size: 0.7 },
  { kind: "mountains", lon: 103.9, lat: 21.7, size: 0.8 },
  { kind: "mountains", lon: 107.6, lat: 14.6, size: 0.6, flip: true },
  { kind: "wave", lon: 110.6, lat: 18.3 },
  { kind: "wave", lon: 112.9, lat: 14.6, size: 0.9 },
  { kind: "wave", lon: 111.4, lat: 11.2 },
  { kind: "wave", lon: 108.9, lat: 9.2, size: 0.8 },
  { kind: "boat", lon: 107.9, lat: 19.3, size: 0.8 },
  { kind: "boat", lon: 110.3, lat: 12.6, size: 0.75, flip: true },
  { kind: "rice", lon: 105.6, lat: 10.0, size: 0.55 },
  { kind: "tree", lon: 105.0, lat: 19.2, size: 0.8 },
];

// Chỉ đặt ở vùng ven, chừa khoảng giữa cho Hải Phòng, chấm đặc sản và tên tỉnh.
const PROVINCE_DECOR: DecorItem[] = [
  { kind: "sun", lon: 107.18, lat: 21.66, size: 1.1 },
  { kind: "stars", lon: 106.75, lat: 21.7 },
  { kind: "stars", lon: 105.85, lat: 21.35, size: 0.8 },
  { kind: "stars", lon: 107.22, lat: 21.15, size: 0.8 },
  { kind: "cloud", lon: 106.3, lat: 21.72, size: 0.9 },
  { kind: "cloud", lon: 105.72, lat: 21.48, size: 0.75, flip: true },
  { kind: "mountains", lon: 105.78, lat: 21.68, size: 0.8, flip: true },
  { kind: "mountains", lon: 106.95, lat: 21.42, size: 0.8 },
  { kind: "karst", lon: 107.2, lat: 20.55, size: 0.9 },
  { kind: "boat", lon: 106.98, lat: 20.3, size: 0.85 },
  { kind: "wave", lon: 107.22, lat: 20.25, size: 0.9 },
  { kind: "rice", lon: 105.78, lat: 20.55, size: 0.7 },
  { kind: "rice", lon: 106.3, lat: 20.22, size: 0.7 },
  { kind: "tree", lon: 105.68, lat: 20.9, size: 0.8 },
  { kind: "grass", lon: 105.95, lat: 20.25 },
];

function Decor({
  proj,
  scale,
  items,
}: {
  proj: MapProj;
  scale: number;
  items: DecorItem[];
}) {
  return (
    <g className="bd-fade">
      {items.map((d, i) => {
        const [x, y] = geo(proj, d.lon, d.lat);
        return (
          <OnScreen key={i} x={x} y={y} scale={scale}>
            <Scenery kind={d.kind} size={d.size} flip={d.flip} />
          </OnScreen>
        );
      })}
    </g>
  );
}

function Islands({
  pts,
  r,
}: {
  pts: readonly (readonly number[])[];
  r: number;
}) {
  return (
    <g className="bd-fade">
      {pts.map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r={r} fill="currentColor" />
      ))}
    </g>
  );
}

function MapLabel({
  x,
  y,
  size,
  weight = 500,
  opacity = 0.85,
  anchor = "middle",
  children,
}: {
  x: number;
  y: number;
  size: number;
  weight?: number;
  opacity?: number;
  anchor?: "start" | "middle";
  children: React.ReactNode;
}) {
  return (
    <g className="bd-fade">
      <text
        x={x}
        y={y}
        fontSize={size}
        fontWeight={weight}
        textAnchor={anchor}
        fill="currentColor"
        opacity={opacity}
      >
        {children}
      </text>
    </g>
  );
}

/** Con dấu son nhỏ đánh dấu quê, cùng kiểu với dấu số đời trên thẻ. */
function Seal({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <rect
      x={x - size / 2}
      y={y - size / 2}
      width={size}
      height={size}
      rx={size * 0.22}
      transform={`rotate(-6 ${x} ${y})`}
      className="bd-fade bd-seal"
    />
  );
}

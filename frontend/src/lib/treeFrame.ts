import { VN_MAP } from "@/components/tree/vnMap";

/**
 * Khung nhìn của cây: nền đứng yên trong khung, cây chỉ di chuyển trong phạm vi vừa đủ để xem hết,
 * không kéo được ra ngoài nền. Thu nhỏ hết cỡ thì cả cây treo ngay dưới dấu Hải Phòng trên bản đồ.
 */

export type Viewport = { x: number; y: number; zoom: number };
export type Bounds = { minX: number; maxX: number; minY: number; maxY: number; /** tâm thẻ trên cùng */ crownX: number };
export type Frame = { w: number; h: number };

export const MOBILE_W = 640;
export const PANEL_W = 340;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number) => v * v * (3 - 2 * v);
export const progress = (z: number, from: number, to: number) =>
  smooth(clamp01((Math.log(z) - Math.log(from)) / (Math.log(to) - Math.log(from))));

/**
 * Mốc zoom (thang log) tính theo mức thu nhỏ tối đa: hết cỡ thấy bản đồ nước, giữa chặng thấy tỉnh,
 * phóng to thấy nhà thờ. Mức mở đầu (0,9 / 0,7 trên điện thoại) luôn đã tới nhà thờ.
 */
export function zoomStops(minZoom: number) {
  const home = clamp(minZoom * 2.5, 0.7, 0.9);
  return { country: minZoom, province: Math.sqrt(minZoom * home), home };
}

/** Bản đồ nước trong khung: tỉ lệ, mép trên và độ cao của dấu Hải Phòng. */
export function countryFit({ w, h }: Frame) {
  const scale = Math.min((w * 0.9) / VN_MAP.w, (h * 0.88) / VN_MAP.h);
  // Điện thoại: chừa ô tìm kiếm phía trên.
  const top = Math.min((h - VN_MAP.h * scale) / 2, w < MOBILE_W ? 64 : h * 0.04);
  return { scale, top, targetY: top + VN_MAP.target.y * scale };
}

/** Khoảng chừa quanh cây (pixel màn hình) theo mức zoom: cột đời, nút điều khiển, bản đồ nhỏ, bảng thông tin. */
function pads(frame: Frame, zoom: number, minZoom: number, panel: boolean) {
  const stops = zoomStops(minZoom);
  const a = progress(zoom, stops.country, stops.province);
  // Còn thấy bản đồ tỉnh thì vẫn chừa phía trên cho hàng đặc sản; tới nhà thờ mới thu lại.
  const b = progress(zoom, stops.province, stops.home);
  const mobile = frame.w < MOBILE_W;
  return {
    left: mobile ? lerp(68, 116, a) : 140,
    right: mobile ? 12 : panel ? PANEL_W + 24 : 28,
    top: lerp(countryFit(frame).targetY + 20, mobile ? 84 : 30, b),
    bottom: mobile && panel ? frame.h * 0.64 : lerp(24, mobile ? 48 : 128, a),
  };
}

/** Thu nhỏ tối đa = cả cây vừa khít phần khung dưới dấu Hải Phòng. */
export function minZoomFor(frame: Frame, b: Bounds) {
  if (!frame.w || !Number.isFinite(b.minX)) return 0.05;
  const p = pads(frame, 0.1, 0.1, false);
  const fit = Math.min(
    (frame.w - p.left - p.right) / (b.maxX - b.minX),
    (frame.h - p.top - p.bottom) / (b.maxY - b.minY),
  );
  return clamp(fit, 0.02, 0.6);
}

export function clampViewport(v: Viewport, frame: Frame, b: Bounds, minZoom: number, panel: boolean): Viewport {
  if (!frame.w || !Number.isFinite(b.minX)) return v;
  const zoom = Math.max(v.zoom, minZoom);
  // Phải nâng zoom thì giữ nguyên điểm giữa khung.
  const k = zoom / v.zoom;
  let x = frame.w / 2 - (frame.w / 2 - v.x) * k;
  let y = frame.h / 2 - (frame.h / 2 - v.y) * k;

  const p = pads(frame, zoom, minZoom, panel);

  const treeW = (b.maxX - b.minX) * zoom;
  const roomW = frame.w - p.left - p.right;
  const left = treeW <= roomW + 0.5 ? p.left + (roomW - treeW) / 2 : clamp(x + b.minX * zoom, frame.w - p.right - treeW, p.left);
  x = left - b.minX * zoom;

  const treeH = (b.maxY - b.minY) * zoom;
  const top = Math.max(frame.h - p.bottom - treeH, Math.min(p.top, y + b.minY * zoom));
  y = (treeH <= frame.h - p.top - p.bottom + 0.5 ? p.top : top) - b.minY * zoom;
  return { x, y, zoom };
}

export const sameViewport = (a: Viewport, b: Viewport) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 0.0005;

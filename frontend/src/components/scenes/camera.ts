import { DOOR_FRONT, DOOR_NEAR, K } from "./PorchScene";

/**
 * Đường đi của máy quay: sân → cửa → xuyên qua cửa → bàn thờ. Chạy xuôi rồi chạy ngược nên vòng lặp không có chỗ cắt.
 * Mọi lớp dùng chung một mức phóng và một tâm nhìn, tính sẵn thành nhiều mốc sát nhau rồi giao cho trình duyệt
 * nội suy (transform / opacity), vì vậy các lớp luôn khớp nhau và không phải vẽ lại từng khung hình.
 */
export const ONE_WAY = 22_000; // mili giây cho một lượt đi

// [giây, mức phóng của toàn cảnh, mức phóng của bàn thờ, độ mở cửa]
const KEYS = [
  [0, 1, 0.66, 0],
  [4, 1.16, 0.66, 0],
  [10, K * 0.98, 0.68, 0],
  [14, K * 1.22, 0.8, 1],
  [18.4, K * 3.7, 1, 1],
  [22, K * 4.2, 1.05, 1],
] as const;

/** Nội suy trơn đi qua mọi mốc, không vọt lố (Fritsch–Carlson), đứng yên ở hai đầu để đổi chiều êm. */
function smooth(col: 1 | 2 | 3, map: (v: number) => number) {
  const x = KEYS.map((k) => k[0]);
  const y = KEYS.map((k) => map(k[col]));
  const d = x.slice(1).map((v, i) => (y[i + 1] - y[i]) / (v - x[i]));
  const m = x.map((_, i) => (i === 0 || i === x.length - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (t: number) => {
    let i = 0;
    while (i < x.length - 2 && t > x[i + 1]) i++;
    const h = x[i + 1] - x[i];
    const s = (t - x[i]) / h;
    return y[i] * (1 + 2 * s) * (1 - s) ** 2 + m[i] * h * s * (1 - s) ** 2 + y[i + 1] * s * s * (3 - 2 * s) + m[i + 1] * h * s * s * (s - 1);
  };
}
const zoomAt = smooth(1, Math.log);
const altarAt = smooth(2, Math.log);
const doorAt = smooth(3, (v) => v);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Phóng lớp vẽ 1600×600 lên `s` lần sao cho điểm (px, py) nằm ở (fx, fy) của khung. */
const place = (s: number, px: number, py: number, fy: number) =>
  `translate(${(((800 - px * s) / 1600) * 100).toFixed(4)}%, ${(((fy - py * s) / 600) * 100).toFixed(4)}%) scale(${s.toFixed(5)})`;

export type Layer = "sky" | "house" | "glow" | "porch" | "altar" | "left" | "right";

export function cameraFrames(): Record<Layer, Keyframe[]> {
  const out: Record<Layer, Keyframe[]> = { sky: [], house: [], glow: [], porch: [], altar: [], left: [], right: [] };
  const N = 176;
  for (let k = 0; k <= N; k++) {
    const t = (k / N) * (ONE_WAY / 1000);
    const z = Math.exp(zoomAt(t));
    const fy = DOOR_FRONT.y - (DOOR_FRONT.y - DOOR_NEAR.y) * clamp((z - 1) / (K - 1)) + 10 * clamp((z / K - 1) / 2);
    const shown = 1 - clamp((z / K - 0.84) / 0.13); // toàn cảnh nhường chỗ cho cảnh gần khi hai hình gần bằng nhau
    // Cất trời khi nhà đã che kín khung, và phải xong hẳn TRƯỚC khi nhà bắt đầu mờ (0.84):
    // hai việc chạm nhau thì trời sáng lọt qua, thấy như một vết chớp.
    const sky = z / K >= 0.78 ? 0 : 1;
    const far = (s: number) => place(s, DOOR_FRONT.x, DOOR_FRONT.y, fy);
    out.sky.push({ transform: far(z ** 0.35), opacity: sky });
    out.house.push({ transform: far(z), opacity: shown });
    // Cảnh cửa và bàn thờ bật sẵn từ lúc còn bị che kín, để trình duyệt vẽ xong trước khi lộ ra.
    out.glow.push({ transform: far(z), opacity: 1 - clamp((z / K - 0.42) / 0.4) });
    out.porch.push({ transform: place(z / K, DOOR_NEAR.x, DOOR_NEAR.y, fy), opacity: z / K > 0.5 && z / K < 3.95 ? 1 : 0 });
    out.altar.push({ transform: place(Math.exp(altarAt(t)), 800, 300, fy), opacity: z / K > 0.6 ? 1 : 0 });
    const fold = { transform: `scaleX(${(1 - 0.87 * clamp(doorAt(t))).toFixed(4)})` };
    out.left.push(fold);
    out.right.push(fold);
  }
  return out;
}

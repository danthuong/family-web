import "server-only";

import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Ảnh trang trí do ban quản trị tự đặt vào frontend/public/images/.
 * - images/public/…: xem được cả khi chưa đăng nhập (logo, ảnh trang đăng nhập).
 * - images/…: chỉ khi đã đăng nhập (proxy chặn).
 * Chưa có file → trả null để hiện ô giữ chỗ.
 */
export const SITE_IMAGES = {
  logo: { dir: "images/public", name: "logo", label: "Logo dòng họ", size: "Vuông, từ 256×256, nền trong suốt (PNG/SVG)" },
  login: { dir: "images/public", name: "login", label: "Ảnh trang đăng nhập", size: "Dọc 3:4, khoảng 1200×1600" },
  hero: { dir: "images", name: "hero", label: "Ảnh lớn trang chủ (nhà thờ họ / quê hương)", size: "Ngang 8:3, khoảng 2400×900" },
  about: { dir: "images", name: "about", label: "Ảnh giới thiệu dòng họ", size: "Ngang 4:3, khoảng 1600×1200" },
} as const;

export type SiteImageKey = keyof typeof SITE_IMAGES;
const EXTS = ["webp", "jpg", "jpeg", "png", "svg"];

export function siteImage(key: SiteImageKey): string | null {
  const { dir, name } = SITE_IMAGES[key];
  for (const ext of EXTS) {
    const rel = `${dir}/${name}.${ext}`;
    if (existsSync(path.join(process.cwd(), "public", rel))) return `/${rel}`;
  }
  return null;
}

export function siteImageHint(key: SiteImageKey): string {
  const { dir, name, size } = SITE_IMAGES[key];
  return `frontend/public/${dir}/${name}.jpg · ${size}`;
}

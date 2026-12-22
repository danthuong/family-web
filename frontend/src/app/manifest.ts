import type { MetadataRoute } from "next";

/** Để thêm web vào màn hình chính (iPhone bắt buộc có bước này mới nhận được thông báo).
 *  File này xem được khi chưa đăng nhập nên không ghi tên dòng họ. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Gia phả dòng họ",
    short_name: "Gia phả",
    lang: "vi",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#c62828",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { TEXT_COOKIE, THEME_COOKIE } from "@/lib/constants";

import "./globals.css";

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["vietnamese", "latin"],
  weight: ["200", "300", "400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: { default: "Gia phả dòng họ", template: "%s · Gia phả dòng họ" },
  appleWebApp: { capable: true, title: "Gia phả" },
  icons: { icon: "/favicon.ico", apple: "/icons/apple-touch-icon.png" },
  robots: { index: false, follow: false, nocache: true },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Mọi trang render theo từng request để nhận CSP nonce mới (xem src/proxy.ts).
  await connection();
  const jar = await cookies();
  const theme = jar.get(THEME_COOKIE)?.value;
  const text = jar.get(TEXT_COOKIE)?.value;
  return (
    <html
      lang="vi"
      className={`${beVietnam.variable} h-full antialiased`}
      data-theme={theme === "light" || theme === "dark" ? theme : undefined}
      data-text={text === "large" ? "large" : undefined}
    >
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}

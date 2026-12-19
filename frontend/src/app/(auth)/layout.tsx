import { connection } from "next/server";

import { TurnstileProvider } from "@/components/auth/Turnstile";
import { ImageSlot } from "@/components/site/ImageSlot";
import { LogoMark } from "@/components/site/LogoMark";
import { TempleDrawing } from "@/components/site/TempleDrawing";
import { ThemeSettings } from "@/components/site/ThemeSettings";
import { siteImage } from "@/lib/siteImages";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Đọc biến môi trường lúc chạy (không chốt lúc build) để bật/tắt Turnstile không cần build lại.
  await connection();
  const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY ?? "";
  const loginImage = siteImage("login");
  return (
    <div className="grid flex-1 lg:grid-cols-[1fr_minmax(0,40rem)]">
      {/* Ảnh bên trái (màn hình lớn) — chưa đăng nhập nên không lộ tên dòng họ hay dữ liệu nào. */}
      <aside className="relative hidden p-4 lg:block">
        {loginImage ? (
          <>
            <ImageSlot src={loginImage} alt="" className="h-full min-h-[calc(100dvh-2rem)] rounded-[2rem]" />
            <div className="pointer-events-none absolute inset-x-4 bottom-4 h-1/2 rounded-b-[2rem] bg-gradient-to-t from-black/60 to-transparent" />
          </>
        ) : (
          // Chưa đặt ảnh (public/images/public/login.jpg): nền son, nhà thờ họ nét trắng tự vẽ.
          <div className="relative h-full min-h-[calc(100dvh-2rem)] auth-panel overflow-hidden rounded-[2rem]">
            <TempleDrawing className="auth-temple absolute right-0 bottom-[28%] left-0 w-full" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-4 bottom-4 p-10 text-white">
          <p className="text-5xl font-extrabold tracking-[-0.04em]">Uống nước nhớ nguồn</p>
          <p className="mt-3 max-w-md text-lg text-white/80">Trang gia phả riêng của dòng họ, chỉ con cháu đã được xác minh mới xem được</p>
        </div>
      </aside>

      <main className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2.5">
            <LogoMark src={siteImage("logo")} size={36} />
            <span className="text-lg font-extrabold tracking-tight">Gia phả dòng họ</span>
          </span>
          <ThemeSettings />
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <TurnstileProvider siteKey={turnstileSiteKey}>{children}</TurnstileProvider>
        </div>
      </main>
    </div>
  );
}

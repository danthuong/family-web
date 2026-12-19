"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { IconBell, IconClose, IconMenu } from "@/components/site/Icons";
import { LogoMark } from "@/components/site/LogoMark";
import { ThemeSettings } from "@/components/site/ThemeSettings";
import { api } from "@/lib/api/client";

const LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/tree", label: "Cây gia phả" },
  { href: "/people", label: "Thành viên" },
  { href: "/news", label: "Bản tin" },
  { href: "/events", label: "Lịch giỗ" },
  { href: "/media", label: "Thư viện" },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Count({ n, className = "" }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={`min-w-5 rounded-full bg-son px-1.5 text-center text-[11px] leading-5 font-bold text-on-son ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function SiteHeader({
  clanName,
  logo,
  userName,
  isAdmin,
  unread,
  adminPending,
  adminHref,
}: {
  clanName: string;
  logo: string | null;
  userName: string;
  isAdmin: boolean;
  unread: number;
  adminPending: number;
  adminHref: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Đổi trang thì đóng các menu (cập nhật ngay trong lúc render, không cần effect).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobile(false);
    setMenu(false);
  }

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  async function logout() {
    await api.POST("/api/auth/logout");
    router.replace("/login");
    router.refresh();
  }

  const initial = userName.trim().split(/\s+/).pop()?.[0]?.toUpperCase() ?? "?";

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
      <div
        className={`mx-auto flex max-w-6xl items-center gap-2 rounded-full border px-3 py-2 transition-[background-color,border-color,box-shadow] duration-300 sm:px-4 ${
          scrolled || mobile ? "shadow-soft border-line bg-surface/90 backdrop-blur-xl" : "border-transparent bg-transparent"
        }`}
      >
        <Link href="/" className="mr-auto flex min-w-0 items-center gap-2.5 rounded-full pr-2">
          <LogoMark src={logo} size={36} />
          <span className="truncate text-lg font-extrabold tracking-tight">{clanName}</span>
        </Link>

        <nav aria-label="Chính" className="hidden items-center gap-0.5 lg:flex">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(pathname, l.href) ? "page" : undefined}
              className={`rounded-full px-4 py-2 text-[15px] transition-colors ${
                isActive(pathname, l.href) ? "bg-paper-dark font-semibold text-ink" : "text-ink hover:bg-paper-dark"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1">
          {isAdmin && (
            <Link
              href={adminHref}
              className="ml-1 hidden items-center gap-1.5 rounded-full bg-son px-4 py-2 text-[15px] font-semibold text-on-son hover:bg-son-dark sm:flex"
            >
              Quản trị
              {adminPending > 0 && (
                <span className="min-w-5 rounded-full bg-on-son px-1.5 text-center text-[11px] leading-5 font-bold text-son">
                  {adminPending > 99 ? "99+" : adminPending}
                </span>
              )}
            </Link>
          )}
          <Link
            href="/notifications"
            aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}
            className="relative flex size-10 items-center justify-center rounded-full hover:bg-paper-dark"
          >
            <IconBell />
            <Count n={unread} className="absolute -top-0.5 -right-0.5" />
          </Link>
          <ThemeSettings />

          <div ref={menuRef} className="relative hidden sm:block">
            <button
              type="button"
              aria-label="Tài khoản"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
              className="flex size-10 items-center justify-center rounded-full bg-paper-dark font-bold hover:ring-2 hover:ring-line"
            >
              {initial}
            </button>
            {menu && (
              <div className="shadow-soft absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-3xl border border-line bg-surface p-2">
                <p className="truncate px-3 pt-2 pb-3 text-sm text-ink-soft">
                  {userName}
                  {isAdmin && <span className="ml-1 font-semibold text-son">· Quản trị</span>}
                </p>
                <Link href="/me" className="block rounded-2xl px-3 py-2.5 hover:bg-paper-dark">Tài khoản của tôi</Link>
                <Link href="/me/requests" className="block rounded-2xl px-3 py-2.5 hover:bg-paper-dark">Đề xuất của tôi</Link>
                <Link href="/relationship" className="block rounded-2xl px-3 py-2.5 hover:bg-paper-dark">Xưng hô trong họ</Link>
                <button type="button" onClick={logout} className="block w-full rounded-2xl px-3 py-2.5 text-left text-danger hover:bg-paper-dark">
                  Đăng xuất
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label={mobile ? "Đóng menu" : "Mở menu"}
            aria-expanded={mobile}
            onClick={() => setMobile(!mobile)}
            className="flex size-10 items-center justify-center rounded-full hover:bg-paper-dark lg:hidden"
          >
            {mobile ? <IconClose /> : <IconMenu />}
          </button>
        </div>
      </div>

      {mobile && (
        <nav aria-label="Chính (di động)" className="shadow-soft mx-auto mt-2 flex max-w-6xl flex-col gap-1 rounded-3xl border border-line bg-surface p-3 lg:hidden">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`rounded-2xl px-4 py-3 text-lg ${isActive(pathname, l.href) ? "bg-paper-dark font-semibold" : "hover:bg-paper-dark"}`}
            >
              {l.label}
            </Link>
          ))}
          <div className="my-1 border-t border-line" />
          {isAdmin && (
            <Link href={adminHref} className="flex items-center justify-between rounded-2xl px-4 py-3 text-lg font-semibold text-son hover:bg-paper-dark">
              Quản trị <Count n={adminPending} />
            </Link>
          )}
          <Link href="/me" className="rounded-2xl px-4 py-3 text-lg hover:bg-paper-dark">Tài khoản của tôi</Link>
          <Link href="/me/requests" className="rounded-2xl px-4 py-3 text-lg hover:bg-paper-dark">Đề xuất của tôi</Link>
          <button type="button" onClick={logout} className="rounded-2xl px-4 py-3 text-left text-lg text-danger hover:bg-paper-dark">
            Đăng xuất
          </button>
        </nav>
      )}
    </header>
  );
}

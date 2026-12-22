import Link from "next/link";

import { serverApi } from "@/lib/api/server";
import { requireAdmin } from "@/lib/session";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  if (!me.totp_enabled) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4 rounded-2xl border border-line bg-surface p-8 text-center">
        <h1 className="tracking-tight text-2xl font-bold text-ink">Cần bật xác thực 2 lớp</h1>
        <p className="text-ink-soft">
          Để bảo vệ dữ liệu dòng họ, quản trị viên phải bật xác thực 2 lớp (mã 6 số trên điện thoại) trước khi dùng trang
          quản trị. Việc này chỉ mất khoảng 2 phút.
        </p>
        <Link href="/me#2fa" className="self-center rounded-full bg-son px-6 py-3 font-semibold text-on-son hover:bg-son-dark">
          Thiết lập ngay
        </Link>
      </div>
    );
  }
  const api = await serverApi();
  const [{ data: users }, { data: reqs }] = await Promise.all([
    api.GET("/api/admin/users/counts"),
    api.GET("/api/admin/requests/counts"),
  ]);
  const tabs = [
    { href: "/admin/requests", label: "Đề xuất", count: reqs?.pending ?? 0 },
    { href: "/admin/users", label: "Tài khoản", count: users?.pending ?? 0 },
    { href: "/admin/posts", label: "Bản tin", count: 0 },
    { href: "/admin/activity", label: "Nhật ký", count: 0 },
    { href: "/admin/deleted", label: "Hồ sơ đã xoá", count: 0 },
    { href: "/admin/settings", label: "Thông tin dòng họ", count: 0 },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-3">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">Quản trị</h1>
        <nav className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} className="rounded-lg px-3 py-2 font-medium hover:bg-paper-dark">
              {t.label}
              {t.count > 0 && <span className="ml-1.5 rounded-full bg-son px-2 py-0.5 text-xs font-semibold text-on-son">{t.count}</span>}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}

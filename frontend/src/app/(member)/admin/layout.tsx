import Link from "next/link";

import { serverApi } from "@/lib/api/server";
import { requireAdmin } from "@/lib/session";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const api = await serverApi();
  const [{ data: users }, { data: reqs }] = await Promise.all([
    api.GET("/api/admin/users/counts"),
    api.GET("/api/admin/requests/counts"),
  ]);
  const tabs = [
    { href: "/admin/requests", label: "Đề xuất", count: reqs?.pending ?? 0 },
    { href: "/admin/users", label: "Tài khoản", count: users?.pending ?? 0 },
    { href: "/admin/activity", label: "Nhật ký", count: 0 },
    { href: "/admin/settings", label: "Thông tin dòng họ", count: 0 },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-3">
        <h1 className="font-serif text-3xl font-semibold text-son">Quản trị</h1>
        <nav className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} className="rounded-lg px-3 py-2 font-medium hover:bg-paper-dark">
              {t.label}
              {t.count > 0 && <span className="ml-1.5 rounded-full bg-son px-2 py-0.5 text-xs font-semibold text-white">{t.count}</span>}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}

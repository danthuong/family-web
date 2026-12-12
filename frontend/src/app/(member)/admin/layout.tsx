import Link from "next/link";

import { requireAdmin } from "@/lib/session";

const TABS = [{ href: "/admin/users", label: "Tài khoản" }];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-3">
        <h1 className="font-serif text-3xl font-semibold text-son">Quản trị</h1>
        <nav className="flex gap-1">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} className="rounded-lg px-3 py-2 font-medium hover:bg-paper-dark">
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}

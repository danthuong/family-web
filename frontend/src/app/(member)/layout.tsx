import Link from "next/link";

import { LogoutButton } from "@/components/auth/LogoutButton";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/tree", label: "Cây gia phả" },
  { href: "/people", label: "Thành viên" },
  { href: "/me/requests", label: "Đề xuất của tôi" },
];

function Count({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className="ml-1.5 rounded-full bg-son px-2 py-0.5 text-xs font-semibold text-white">{n > 99 ? "99+" : n}</span>;
}

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  const api = await serverApi();
  const isAdmin = me.role === "admin";
  const [notif, users, reqs] = await Promise.all([
    api.GET("/api/notifications", { params: { query: { limit: 1 } } }),
    isAdmin ? api.GET("/api/admin/users/counts") : Promise.resolve(null),
    isAdmin ? api.GET("/api/admin/requests/counts") : Promise.resolve(null),
  ]);
  const unread = notif.data?.unread ?? 0;
  const adminPending = (users?.data?.pending ?? 0) + (reqs?.data?.pending ?? 0);

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="font-serif text-xl font-semibold text-son">
            Gia phả dòng họ
          </Link>
          <nav className="flex flex-wrap items-center gap-1">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="rounded-lg px-3 py-2 hover:bg-paper-dark">
                {l.label}
              </Link>
            ))}
            <Link href="/notifications" className="rounded-lg px-3 py-2 hover:bg-paper-dark">
              Thông báo
              <Count n={unread} />
            </Link>
            {isAdmin && (
              <Link href={(reqs?.data?.pending ?? 0) > 0 ? "/admin/requests" : "/admin/users"} className="rounded-lg px-3 py-2 hover:bg-paper-dark">
                Quản trị
                <Count n={adminPending} />
              </Link>
            )}
            <Link href="/me" className="rounded-lg px-3 py-2 hover:bg-paper-dark">
              {me.full_name}
              {isAdmin && (
                <span className="ml-2 rounded bg-bronze/20 px-1.5 py-0.5 text-xs font-semibold text-wood">Quản trị</span>
              )}
            </Link>
            <LogoutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </>
  );
}

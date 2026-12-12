import Link from "next/link";

import { LogoutButton } from "@/components/auth/LogoutButton";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const LINKS = [{ href: "/", label: "Trang chủ" }];

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  let pending = 0;
  if (me.role === "admin") {
    const api = await serverApi();
    const { data } = await api.GET("/api/admin/users/counts");
    pending = data?.pending ?? 0;
  }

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
            {me.role === "admin" && (
              <Link href="/admin/users" className="rounded-lg px-3 py-2 hover:bg-paper-dark">
                Quản trị
                {pending > 0 && (
                  <span className="ml-1.5 rounded-full bg-son px-2 py-0.5 text-xs font-semibold text-white">
                    {pending}
                  </span>
                )}
              </Link>
            )}
            <Link href="/me" className="rounded-lg px-3 py-2 hover:bg-paper-dark">
              {me.full_name}
              {me.role === "admin" && (
                <span className="ml-2 rounded bg-bronze/20 px-1.5 py-0.5 text-xs font-semibold text-wood">
                  Quản trị
                </span>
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

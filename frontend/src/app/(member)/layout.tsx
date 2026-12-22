import { PushSync } from "@/components/notifications/PushSync";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { serverApi } from "@/lib/api/server";
import { clanDisplayName } from "@/lib/clan";
import { getClan, requireMember } from "@/lib/session";
import { siteImage } from "@/lib/siteImages";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  const api = await serverApi();
  const isAdmin = me.role === "admin";
  const [notif, users, reqs, clan] = await Promise.all([
    api.GET("/api/notifications", { params: { query: { limit: 1 } } }),
    isAdmin ? api.GET("/api/admin/users/counts") : Promise.resolve(null),
    isAdmin ? api.GET("/api/admin/requests/counts") : Promise.resolve(null),
    getClan(),
  ]);
  const pendingReqs = reqs?.data?.pending ?? 0;
  const clanName = clanDisplayName(clan.data?.name);

  return (
    <>
      <PushSync />
      <div className="contents print:hidden">
      <SiteHeader
        clanName={clanName}
        logo={siteImage("logo")}
        userName={me.full_name}
        isAdmin={isAdmin}
        unread={notif.data?.unread ?? 0}
        adminPending={(users?.data?.pending ?? 0) + pendingReqs}
        adminHref={pendingReqs > 0 ? "/admin/requests" : "/admin/users"}
      />
      </div>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pt-8 pb-4 print:max-w-none print:p-0">{children}</main>
      <div className="contents print:hidden">
        <SiteFooter clan={clan.data} clanName={clanName} />
      </div>
    </>
  );
}

import Link from "next/link";

import { PushSettings } from "@/components/notifications/PushSettings";
import { MarkAllRead } from "@/components/requests/MarkAllRead";
import { serverApi } from "@/lib/api/server";
import { formatDateTime } from "@/lib/format";
import { describeNotification } from "@/lib/notifications";
import { requireMember } from "@/lib/session";

export default async function NotificationsPage() {
  const me = await requireMember();
  const api = await serverApi();
  const { data } = await api.GET("/api/notifications", { params: { query: { limit: 100 } } });
  const items = data?.items ?? [];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <h1 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Thông báo</h1>
        {(data?.unread ?? 0) > 0 && <MarkAllRead />}
      </div>
      <section className="rounded-3xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="mb-2 text-xl font-bold tracking-tight">Nhận thông báo trên thiết bị này</h2>
        <PushSettings />
      </section>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">Chưa có thông báo nào.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
          {items.map((n) => {
            const { text, href } = describeNotification(n, me.role === "admin");
            const body = (
              <div className={`flex items-start gap-3 px-5 py-4 transition-colors ${href ? "hover:bg-paper-dark" : ""}`}>
                <span className={`mt-2 size-2.5 shrink-0 rounded-full ${n.read ? "" : "bg-son"}`} role={n.read ? undefined : "img"} aria-label={n.read ? undefined : "Chưa đọc"} />
                <div>
                  <p className={n.read ? "text-ink-soft" : "font-medium"}>{text}</p>
                  <p className="mt-0.5 text-sm text-ink-soft">{formatDateTime(n.created_at)}</p>
                </div>
              </div>
            );
            return <li key={n.id}>{href ? <Link href={href}>{body}</Link> : body}</li>;
          })}
        </ul>
      )}
    </div>
  );
}

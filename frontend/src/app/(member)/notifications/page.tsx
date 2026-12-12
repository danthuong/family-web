import Link from "next/link";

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
      <div className="flex items-center justify-between gap-3">
        <h1 className="tracking-tight text-3xl font-bold text-ink">Thông báo</h1>
        {(data?.unread ?? 0) > 0 && <MarkAllRead />}
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">Chưa có thông báo nào.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((n) => {
            const { text, href } = describeNotification(n, me.role === "admin");
            const body = (
              <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${n.read ? "border-line bg-surface" : "border-bronze bg-bronze/10"}`}>
                {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-son" aria-label="Chưa đọc" />}
                <div>
                  <p>{text}</p>
                  <p className="text-sm text-ink-soft">{formatDateTime(n.created_at)}</p>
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

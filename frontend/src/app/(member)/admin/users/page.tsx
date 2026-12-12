import type { Metadata } from "next";
import Link from "next/link";

import { InviteForm } from "@/components/admin/InviteForm";
import { UserActions } from "@/components/admin/UserActions";
import { UserExtraActions } from "@/components/admin/UserExtraActions";
import { serverApi } from "@/lib/api/server";
import type { components } from "@/lib/api/schema";
import { formatDateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Duyệt tài khoản" };

type Filter = components["schemas"]["UserFilter"];
type AdminUser = components["schemas"]["AdminUserOut"];

const TABS: { key: Filter; label: string }[] = [
  { key: "pending", label: "Chờ duyệt" },
  { key: "unverified", label: "Chưa xác thực email" },
  { key: "active", label: "Đang hoạt động" },
  { key: "invited", label: "Đã mời" },
  { key: "suspended", label: "Đã khoá" },
  { key: "rejected", label: "Đã từ chối" },
];

const ACTION_LABELS: Record<string, string> = {
  "user.approved": "đã duyệt",
  "user.reactivated": "đã mở lại",
  "user.rejected": "đã từ chối",
  "user.suspended": "đã khoá",
  "user.admin_created_cli": "tạo admin từ máy chủ:",
  "user.invited": "đã mời",
  "user.person_linked": "đã gắn hồ sơ cho",
  "user.role_changed": "đã đổi quyền của",
  "user.totp_reset": "đã đặt lại 2FA cho",
};

export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  const params = await searchParams;
  const filter = (TABS.find((t) => t.key === params.filter)?.key ?? "pending") as Filter;
  const q = typeof params.q === "string" ? params.q : undefined;

  const me = await requireAdmin();
  const api = await serverApi();
  const [{ data: counts }, { data: page }, { data: activity }] = await Promise.all([
    api.GET("/api/admin/users/counts"),
    api.GET("/api/admin/users", { params: { query: { filter, q, limit: 100 } } }),
    api.GET("/api/admin/users/activity", { params: { query: { limit: 20 } } }),
  ]);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <section className="flex flex-col gap-4">
        <InviteForm />
        <div className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/admin/users?filter=${t.key}`}
              className={`rounded-full border px-4 py-2 text-sm font-medium ${
                t.key === filter ? "border-son bg-son text-on-son" : "border-line bg-surface hover:bg-paper-dark"
              }`}
            >
              {t.label} ({counts?.[t.key] ?? 0})
            </Link>
          ))}
        </div>

        <form className="flex gap-2">
          <input type="hidden" name="filter" value={filter} />
          <input
            name="q"
            defaultValue={q}
            placeholder="Tìm theo tên hoặc email…"
            className="w-full rounded-lg border border-line bg-surface px-4 py-2.5"
          />
        </form>

        {page && page.items.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {page.items.map((u) => (
              <UserCard key={u.id} user={u} selfId={me.id} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">
            Không có tài khoản nào.
          </p>
        )}
      </section>

      <aside className="flex flex-col gap-3">
        <h2 className="tracking-tight text-xl font-bold text-ink">Hoạt động gần đây</h2>
        <p className="text-sm text-ink-soft">Mọi thao tác của các admin đều được ghi lại và không thể xoá.</p>
        <ol className="flex flex-col gap-3">
          {(activity ?? []).map((a) => (
            <li key={a.id} className="rounded-lg border border-line bg-surface p-3 text-sm">
              <p>
                <strong>{a.actor_name ?? "Hệ thống"}</strong> {ACTION_LABELS[a.action] ?? a.action}{" "}
                <strong>{a.target_name}</strong>
              </p>
              {a.note && <p className="mt-1 text-ink-soft">“{a.note}”</p>}
              <p className="mt-1 text-xs text-ink-soft">{formatDateTime(a.at)}</p>
            </li>
          ))}
          {activity?.length === 0 && <li className="text-sm text-ink-soft">Chưa có hoạt động.</li>}
        </ol>
      </aside>
    </div>
  );
}

function UserCard({ user: u, selfId }: { user: AdminUser; selfId: string }) {
  const actions =
    u.status === "pending"
      ? u.email_verified
        ? (["approve", "reject"] as const)
        : (["reject"] as const)
      : u.status === "active"
        ? u.role === "admin"
          ? ([] as const)
          : (["suspend"] as const)
        : (["approve"] as const);

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-lg font-semibold">
            {u.full_name}
            {u.role === "admin" && (
              <span className="ml-2 rounded bg-bronze/20 px-1.5 py-0.5 text-xs font-semibold text-wood">Quản trị</span>
            )}
          </p>
          <p className="break-all text-ink-soft">{u.email}</p>
        </div>
        <p className="text-sm text-ink-soft">
          {u.invited ? "Mời" : "Đăng ký"}: {formatDateTime(u.created_at)}
        </p>
      </div>
      {u.claim_note ? (
        <p className="rounded-lg bg-paper px-4 py-3">
          <span className="text-sm text-ink-soft">Tự giới thiệu: </span>
          {u.claim_note}
        </p>
      ) : (
        u.status === "pending" && <p className="text-sm text-ink-soft">Chưa ghi thông tin tự giới thiệu.</p>
      )}
      {u.invited ? (
        <p className="text-sm text-ink-soft">Đã mời, chưa nhận lời mời.</p>
      ) : (
        !u.email_verified && <p className="text-sm text-son">Chưa xác thực email — chưa thể duyệt.</p>
      )}
      {u.approved_by_name && (
        <p className="text-sm text-ink-soft">
          {u.invited ? "Mời bởi" : "Duyệt bởi"} {u.approved_by_name} lúc {formatDateTime(u.approved_at)}
        </p>
      )}
      {u.status === "active" && <UserExtraActions user={u} isSelf={u.id === selfId} />}
      {actions.length > 0 && (
        <UserActions
          userId={u.id}
          actions={[...actions]}
          approveLabel={u.status === "pending" ? undefined : "Mở lại tài khoản"}
        />
      )}
    </li>
  );
}

import Link from "next/link";

import { serverApi } from "@/lib/api/server";
import { formatDateTime } from "@/lib/format";

const LABELS: Record<string, string> = {
  "person.created": "thêm người",
  "person.updated": "sửa thông tin",
  "person.deleted": "xoá người",
  "relation.created": "nối quan hệ",
  "relation.deleted": "gỡ quan hệ",
  "request.submitted": "gửi đề xuất",
  "request.approved": "duyệt đề xuất",
  "request.rejected": "từ chối đề xuất",
  "request.withdrawn": "rút đề xuất",
  "request.edited_by_admin": "sửa nội dung đề xuất trước khi duyệt",
  "user.register": "đăng ký tài khoản",
  "user.verify_email": "xác thực email",
  "auth.login": "đăng nhập",
  "auth.login_failed": "đăng nhập sai mật khẩu",
  "auth.account_locked": "bị tạm khoá do sai mật khẩu nhiều lần",
  "auth.password_changed": "đổi mật khẩu",
  "auth.password_reset": "đặt lại mật khẩu",
  "auth.reset_requested": "yêu cầu đặt lại mật khẩu",
  "user.approved": "duyệt tài khoản",
  "user.reactivated": "mở lại tài khoản",
  "user.rejected": "từ chối tài khoản",
  "user.suspended": "khoá tài khoản",
  "user.admin_created_cli": "tạo admin từ máy chủ",
  "clan.updated": "cập nhật thông tin dòng họ",
  "person.merged": "gộp hồ sơ",
  "person.restored": "khôi phục hồ sơ",
  "user.invited": "mời tham gia",
  "user.invite_accepted": "nhận lời mời",
  "user.person_linked": "gắn hồ sơ cho tài khoản",
  "user.role_changed": "đổi quyền tài khoản",
  "user.totp_reset": "đặt lại 2FA",
  "user.totp_reset_cli": "đặt lại 2FA từ máy chủ",
  "auth.totp_enabled": "bật xác thực 2 lớp",
  "auth.totp_disabled": "tắt xác thực 2 lớp",
  "auth.mfa_failed": "nhập sai mã 2FA",
  "post.created": "lưu nháp bản tin",
  "post.published": "đăng bản tin",
  "post.updated": "sửa bản tin",
  "post.deleted": "xoá bản tin",
  "comment.deleted": "xoá bình luận của người khác",
  "security.read_rate_exceeded": "⚠ tải dữ liệu bất thường",
  "security.auto_suspended": "⚠ tự động khoá tài khoản",
};
const ENTITIES = [
  { key: "", label: "Tất cả" },
  { key: "person", label: "Người" },
  { key: "relation", label: "Quan hệ" },
  { key: "request", label: "Đề xuất" },
  { key: "user", label: "Tài khoản" },
  { key: "post", label: "Bản tin" },
  { key: "auth", label: "Đăng nhập" },
];

type Activity = {
  action: string;
  actor_name: string | null;
  entity: string;
  entity_id: string | null;
  target_name?: string | null;
  before: unknown;
  after: unknown;
};

function label(a: Activity): string {
  const after = a.after as Record<string, unknown> | null;
  if (a.action === "user.role_changed") return after?.role === "admin" ? "cấp quyền quản trị cho" : "thu quyền quản trị của";
  return LABELS[a.action] ?? a.action;
}

function subject(a: Activity) {
  const before = a.before as Record<string, unknown> | null;
  const after = a.after as Record<string, unknown> | null;
  const name = a.target_name ?? ((after?.full_name ?? before?.full_name) as string | undefined);
  if (a.entity === "person" && a.entity_id)
    return <Link href={`/people/${a.entity_id}`} className="text-son hover:underline">{name ?? "hồ sơ"}</Link>;
  if (a.entity === "post" && a.entity_id) {
    const title = (after?.title ?? before?.title) as string | undefined;
    return <Link href={`/news/${a.entity_id}`} className="text-son hover:underline">{title ?? "bản tin"}</Link>;
  }
  if (a.entity === "request" && a.entity_id)
    return <Link href={`/admin/requests/${a.entity_id}`} className="text-son hover:underline">xem đề xuất</Link>;
  if (!name || (a.entity === "user" && name === a.actor_name)) return null; // tự làm cho tài khoản mình
  return <span className="font-medium">{name}</span>;
}

export default async function ActivityPage({ searchParams }: PageProps<"/admin/activity">) {
  const sp = await searchParams;
  const entity = ENTITIES.find((e) => e.key === sp.entity)?.key ?? "";
  const before = typeof sp.before === "string" && /^\d{1,12}$/.test(sp.before) ? Number(sp.before) : undefined;
  const api = await serverApi();
  const isAuth = entity === "auth";
  const { data } = await api.GET("/api/admin/activity", {
    params: { query: { entity: isAuth ? undefined : entity || undefined, auth: isAuth, before_id: before, limit: 50 } },
  });
  const items = data?.items ?? [];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-soft">Nhật ký ghi lại mọi thay đổi và ai đã làm. Không ai sửa hay xoá được nhật ký này, kể cả quản trị viên.</p>
      <div className="flex flex-wrap gap-2">
        {ENTITIES.map((e) => (
          <Link key={e.key} href={e.key ? `/admin/activity?entity=${e.key}` : "/admin/activity"} className={`rounded-full px-4 py-1.5 text-sm font-medium ${entity === e.key ? "bg-son text-on-son" : "border border-line bg-surface"}`}>
            {e.label}
          </Link>
        ))}
      </div>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
            <p>
              <strong>{a.actor_name ?? "Hệ thống"}</strong> {label(a)} {subject(a)}
              {a.request_id && a.entity !== "request" && (
                <Link href={`/admin/requests/${a.request_id}`} className="ml-2 text-xs text-ink-soft underline">
                  (đề xuất)
                </Link>
              )}
            </p>
            <p className="text-sm text-ink-soft">
              {formatDateTime(a.at)}
              {a.ip ? ` · ${a.ip}` : ""}
            </p>
          </li>
        ))}
        {items.length === 0 && <li className="p-8 text-center text-ink-soft">Chưa có hoạt động nào.</li>}
      </ul>
      {data?.next_before_id && (
        <Link href={`/admin/activity?${new URLSearchParams({ ...(entity ? { entity } : {}), before: String(data.next_before_id) })}`} className="self-center text-son hover:underline">
          Xem cũ hơn →
        </Link>
      )}
    </div>
  );
}

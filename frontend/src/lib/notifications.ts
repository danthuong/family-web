import type { components } from "@/lib/api/schema";

export type Notification = components["schemas"]["NotificationOut"];

type D = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v ? v : "");

/** Câu thông báo tiếng Việt + đường dẫn tới đối tượng liên quan. */
export function describeNotification(n: Notification, isAdmin: boolean): { text: string; href: string | null } {
  const d = n.data as D;
  const actor = s(d.actor_name) || "Một quản trị viên";
  const target = s(d.target_name);
  const kind = s(d.kind_label).toLowerCase() || "đề xuất";
  const note = s(d.note) ? ` — “${s(d.note)}”` : "";
  const reqHref = n.ref_id ? (isAdmin ? `/admin/requests/${n.ref_id}` : `/requests/${n.ref_id}`) : null;
  const userHref = isAdmin ? "/admin/users" : null;

  switch (n.type) {
    case "request.submitted": {
      const again = d.resubmitted ? " (đã sửa, gửi lại)" : "";
      const warn = typeof d.warning_count === "number" && d.warning_count > 0 ? ` — ${d.warning_count} cảnh báo cần xem kỹ` : "";
      return { text: `${actor} gửi${again} đề xuất ${kind}${target ? `: ${target}` : ""}${warn}.`, href: reqHref };
    }
    case "request.self_approved":
      return { text: `${actor} đã ${kind}${target ? `: ${target}` : ""} (quản trị viên tự duyệt).`, href: reqHref };
    case "request.approved":
      return { text: `${actor} đã duyệt đề xuất ${kind}${target ? ` (${target})` : ""}${note}.`, href: reqHref };
    case "request.rejected":
      return {
        text: `${actor} đã từ chối đề xuất ${kind}${target ? ` (${target})` : ""}${note}.${isAdmin ? "" : " Bạn có thể sửa và gửi lại."}`,
        href: reqHref,
      };
    case "user.pending":
      return { text: `Tài khoản mới chờ duyệt: ${target} (${s(d.target_email)}).`, href: "/admin/users?filter=pending" };
    case "user.approved":
      return { text: `${actor} đã duyệt tài khoản ${target}${note}.`, href: userHref };
    case "user.reactivated":
      return { text: `${actor} đã mở lại tài khoản ${target}${note}.`, href: userHref };
    case "user.rejected":
      return { text: `${actor} đã từ chối tài khoản ${target}${note}.`, href: userHref };
    case "user.suspended":
      return { text: `${actor} đã khoá tài khoản ${target}${note}.`, href: userHref };
    case "user.invited":
      return { text: `${actor} đã mời ${target} (${s(d.target_email)}) tham gia.`, href: "/admin/users?filter=invited" };
    case "user.person_linked":
      return { text: `${actor} đã ${s(d.note) || "gắn hồ sơ"} cho tài khoản ${target}.`, href: userHref };
    case "user.role_changed":
      return target
        ? { text: `${actor} đã ${s(d.note) || "đổi quyền"} của ${target}.`, href: userHref }
        : { text: `${actor} đã ${d.role === "admin" ? "cấp cho bạn quyền quản trị" : "thu quyền quản trị của bạn"}.`, href: "/me" };
    case "user.totp_reset":
      return { text: `${actor} đã đặt lại xác thực 2 lớp cho ${target}.`, href: userHref };
    case "person.restored":
      return { text: `${actor} đã khôi phục hồ sơ ${target}.`, href: n.ref_id ? `/people/${n.ref_id}` : null };
    case "post.published":
      return {
        text: `${actor} đăng bản tin${s(d.category_label) ? ` (${s(d.category_label).toLowerCase()})` : ""}: ${s(d.title)}`,
        href: n.ref_id ? `/news/${n.ref_id}` : "/news",
      };
    case "post.commented": {
      const others = typeof d.others === "number" && d.others > 0 ? ` và ${d.others} người khác` : "";
      return {
        text: `${actor}${others} bình luận ${d.own_post ? "bản tin của bạn" : "bản tin bạn đang theo dõi"}: ${s(d.title)}`,
        href: n.ref_id ? `/news/${n.ref_id}#binh-luan` : "/news",
      };
    }
    case "clan.updated":
      return { text: `${actor} đã cập nhật thông tin dòng họ.`, href: "/" };
    case "security.read_rate_exceeded":
      return { text: `Cảnh báo: tài khoản ${target} tải dữ liệu bất thường (${d.count} lượt trong 10 phút).`, href: userHref };
    case "security.auto_suspended":
      return { text: `Tài khoản ${target} đã bị tự động khoá vì tải dữ liệu quá mức — cần kiểm tra.`, href: "/admin/users?filter=suspended" };
    default:
      return { text: n.type, href: null };
  }
}

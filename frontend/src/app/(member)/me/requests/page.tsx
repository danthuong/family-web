import Link from "next/link";

import { RequestBadges } from "@/components/requests/RequestMeta";
import { serverApi } from "@/lib/api/server";
import { formatDateTime } from "@/lib/format";

export default async function MyRequestsPage() {
  const api = await serverApi();
  const { data } = await api.GET("/api/requests/mine", { params: { query: { limit: 100 } } });
  const items = data?.items ?? [];
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">Đề xuất của tôi</h1>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">
          Bạn chưa gửi đề xuất nào. Mở hồ sơ một người trong{" "}
          <Link href="/people" className="text-son underline">
            danh sách
          </Link>{" "}
          để đề xuất sửa hoặc thêm người thân.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((r) => (
            <li key={r.id}>
              <Link href={`/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 hover:border-bronze">
                <div>
                  <p className="font-semibold">{r.target_name ?? "—"}</p>
                  <p className="text-sm text-ink-soft">{formatDateTime(r.submitted_at)}</p>
                </div>
                <RequestBadges r={r} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

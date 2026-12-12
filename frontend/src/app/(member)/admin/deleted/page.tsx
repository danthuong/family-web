import Link from "next/link";

import { RestoreButton } from "@/components/admin/RestoreButton";
import { serverApi } from "@/lib/api/server";
import { formatDateTime } from "@/lib/format";

export default async function DeletedPeoplePage() {
  const api = await serverApi();
  const { data } = await api.GET("/api/admin/people/deleted", { params: { query: { limit: 200 } } });
  const items = data ?? [];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-soft">
        Hồ sơ bị xoá hoặc bị gộp vào hồ sơ khác vẫn được giữ lại. Khôi phục sẽ đưa hồ sơ trở lại cây cùng các quan hệ cũ (nếu người
        kia vẫn còn); với hồ sơ đã gộp, các quan hệ đã chuyển sang hồ sơ giữ lại sẽ được trả về.
      </p>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-8 text-center text-ink-soft">Không có hồ sơ nào bị xoá.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <div>
                <p className="font-semibold">
                  {p.full_name}{" "}
                  <span className="font-normal text-ink-soft">
                    {[p.birth_y ? `sinh ${p.birth_y}` : null, p.generation ? `đời ${p.generation}` : null].filter(Boolean).join(" · ")}
                  </span>
                </p>
                <p className="text-sm text-ink-soft">
                  {p.merged_into_id ? (
                    <>
                      Đã gộp vào{" "}
                      <Link href={`/people/${p.merged_into_id}`} className="text-son hover:underline">
                        {p.merged_into_name}
                      </Link>
                    </>
                  ) : (
                    "Đã xoá"
                  )}{" "}
                  bởi {p.by_name ?? "?"} lúc {formatDateTime(p.deleted_at)}
                  {p.reason ? ` — “${p.reason}”` : ""}
                </p>
              </div>
              <RestoreButton id={p.id} name={p.full_name} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

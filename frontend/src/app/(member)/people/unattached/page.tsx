import type { Metadata } from "next";
import Link from "next/link";

import { PersonRow } from "@/components/people/PersonRow";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

export const metadata: Metadata = { title: "Nhánh chờ nối" };

/** Người trong họ chưa nối được vào cây chính (chưa biết cha mẹ/ông bà là ai trong cây). */
export default async function UnattachedPage() {
  const me = await requireMember();
  const api = await serverApi();
  const { data } = await api.GET("/api/people/unattached");
  const branches = data ?? [];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink">Nhánh chờ nối</h1>
        <p className="mt-2 text-ink-soft">
          Những người trong họ đã có hồ sơ nhưng chưa biết nối vào đâu trong cây. Nếu bạn biết cha mẹ hoặc ông bà của
          họ, mở hồ sơ rồi chọn “Nối với người đã có”
          {me.role === "admin" ? " — cả nhánh bên dưới sẽ được đánh lại số đời." : " để đề xuất với ban quản trị."}
        </p>
      </div>
      {branches.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
          Không có nhánh nào đang chờ nối.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {branches.map((b) => (
            <li key={b.person.id}>
              <PersonRow
                p={b.person}
                extra={<span className="text-sm text-ink-soft tabular-nums">{b.size > 1 ? `${b.size} người trong nhánh` : "1 người"}</span>}
              />
            </li>
          ))}
        </ul>
      )}
      <Link href="/people/new?type=unattached" className="self-start font-medium text-son hover:underline">
        + Thêm người chưa rõ nhánh
      </Link>
    </div>
  );
}

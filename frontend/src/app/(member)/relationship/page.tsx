import type { Metadata } from "next";

import { RelationshipPickers, RelationshipResult } from "@/components/people/RelationshipFinder";
import { serverApi } from "@/lib/api/server";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Xưng hô trong họ" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function RelationshipPage({ searchParams }: PageProps<"/relationship">) {
  const sp = await searchParams;
  const me = await getMe();
  const aId = typeof sp.a === "string" && UUID.test(sp.a) ? sp.a : (me?.person_id ?? null);
  const bId = typeof sp.b === "string" && UUID.test(sp.b) ? sp.b : null;
  const api = await serverApi();

  const one = async (id: string | null) => {
    if (!id) return null;
    const { data } = await api.GET("/api/people/{person_id}", { params: { path: { person_id: id } } });
    return data ?? null;
  };
  const [a, b, rel] = await Promise.all([
    one(aId),
    one(bId),
    aId && bId && aId !== bId
      ? api.GET("/api/relationship", { params: { query: { a: aId, b: bId } } }).then((r) => r.data ?? null)
      : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-10">
      <header>
        <h1 className="text-5xl font-extrabold tracking-[-0.04em] sm:text-6xl">Xưng hô trong họ</h1>
        <p className="mt-3 max-w-2xl text-xl text-ink-soft">
          Chọn hai người để xem họ là gì của nhau và gọi nhau thế nào. Thứ bậc anh/chị/em tính theo vai vế của nhánh
          (con nhánh trưởng là anh/chị dù ít tuổi hơn).
        </p>
      </header>
      <RelationshipPickers a={a} b={b} />
      {rel && <RelationshipResult r={rel} />}
      <p className="text-sm text-ink-soft">
        Cách gọi theo thói quen miền Bắc (bác/chú/cô, cậu/dì). Mỗi gia đình có thể gọi khác — đây chỉ là gợi ý.
      </p>
    </div>
  );
}

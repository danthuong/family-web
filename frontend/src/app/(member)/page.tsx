import Link from "next/link";
import ReactMarkdown from "react-markdown";

import { serverApi } from "@/lib/api/server";
import { getMe } from "@/lib/session";

export default async function HomePage() {
  const api = await serverApi();
  const [{ data: clan }, me] = await Promise.all([api.GET("/api/clan"), getMe()]);
  const isAdmin = me?.role === "admin";

  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-2xl border border-line bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold tracking-widest text-bronze uppercase">Gia phả</p>
        <h1 className="mt-2 font-serif text-4xl font-semibold text-son">{clan?.name ?? "Dòng họ của chúng ta"}</h1>
        {clan?.intro_md ? (
          <div className="prose-giapha mx-auto mt-4 max-w-2xl text-left text-ink-soft">
            <ReactMarkdown skipHtml>{clan.intro_md}</ReactMarkdown>
          </div>
        ) : (
          <p className="mx-auto mt-4 max-w-2xl text-ink-soft">
            {isAdmin ? (
              <>
                Chưa có lời giới thiệu dòng họ.{" "}
                <Link href="/admin/settings" className="font-medium text-son underline">
                  Thêm ngay
                </Link>
              </>
            ) : (
              "Ban quản trị đang cập nhật thông tin dòng họ."
            )}
          </p>
        )}
        {clan?.ancestral_hall_address && <p className="mt-4 text-ink">Nhà thờ họ: {clan.ancestral_hall_address}</p>}
      </section>

      {clan && clan.person_count > 0 ? (
        <section className="grid gap-4 sm:grid-cols-3">
          <Stat label="Người trong gia phả" value={clan.person_count} />
          <Stat label="Đang sống" value={clan.living_count} />
          <Stat label="Số đời" value={clan.generation_count} />
        </section>
      ) : null}

      <section className="flex flex-wrap justify-center gap-3">
        {clan?.founder_id ? (
          <>
            <Link href="/tree" className="rounded-lg bg-son px-6 py-3 font-semibold text-white hover:bg-son-dark">
              Xem cây gia phả
            </Link>
            {me?.person_id && (
              <Link href={`/tree?root=${me.person_id}&focus=1`} className="rounded-lg border border-line bg-white px-6 py-3 font-semibold hover:bg-paper-dark">
                Tôi ở đâu trong cây?
              </Link>
            )}
            <Link href={`/people/${clan.founder_id}`} className="rounded-lg border border-line bg-white px-6 py-3 font-semibold hover:bg-paper-dark">
              Hồ sơ Thủy tổ
            </Link>
            <Link href="/people" className="rounded-lg border border-line bg-white px-6 py-3 font-semibold hover:bg-paper-dark">
              Tìm người
            </Link>
          </>
        ) : (
          <div className="w-full rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
            <p>Cây gia phả chưa có ai.</p>
            <Link href="/people/new?type=root" className="mt-4 inline-block rounded-lg bg-son px-6 py-3 font-semibold text-white hover:bg-son-dark">
              {isAdmin ? "Thêm Thủy tổ" : "Đề xuất Thủy tổ"}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-6 text-center">
      <p className="font-serif text-4xl font-semibold text-son">{value.toLocaleString("vi-VN")}</p>
      <p className="mt-1 text-ink-soft">{label}</p>
    </div>
  );
}

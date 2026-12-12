import { serverApi } from "@/lib/api/server";
import { getMe } from "@/lib/session";

export default async function HomePage() {
  const api = await serverApi();
  const [{ data: clan }, me] = await Promise.all([api.GET("/api/clan"), getMe()]);

  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-2xl border border-line bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold tracking-widest text-bronze uppercase">Gia phả</p>
        <h1 className="mt-2 font-serif text-4xl font-semibold text-son">{clan?.name ?? "Dòng họ của chúng ta"}</h1>
        {clan?.intro_md ? (
          <p className="mx-auto mt-4 max-w-2xl whitespace-pre-line text-ink-soft">{clan.intro_md}</p>
        ) : (
          <p className="mx-auto mt-4 max-w-2xl text-ink-soft">
            {me?.role === "admin"
              ? "Chưa có thông tin giới thiệu dòng họ. Phần nhập thông tin sẽ có ở giai đoạn tiếp theo."
              : "Ban quản trị đang cập nhật thông tin dòng họ."}
          </p>
        )}
        {clan?.ancestral_hall_address && (
          <p className="mt-4 text-ink">Nhà thờ họ: {clan.ancestral_hall_address}</p>
        )}
      </section>
      <section className="rounded-2xl border border-dashed border-line p-8 text-center text-ink-soft">
        Cây gia phả và hồ sơ thành viên đang được xây dựng.
      </section>
    </div>
  );
}

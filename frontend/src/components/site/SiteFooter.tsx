import Link from "next/link";

import { IconIncense, IconPhone, IconPin } from "@/components/site/Icons";

type Clan = {
  name?: string | null;
  tagline?: string | null;
  ancestral_hall_address?: string | null;
  ancestor_memorial?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
};

export function SiteFooter({ clan, clanName }: { clan: Clan | null | undefined; clanName: string }) {
  const year = new Date().getFullYear();
  return (
    <footer className="mt-24 bg-band text-on-band">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-3 md:gap-0 md:divide-x md:divide-on-band/15">
        <div className="md:pr-10">
          <p className="text-3xl font-extrabold tracking-tight text-balance lg:text-4xl">Cùng góp gia phả</p>
          <p className="mt-3 text-on-band-soft">
            Biết thông tin về ông bà, cha mẹ, anh chị em? Hãy gửi để ban quản trị bổ sung vào gia phả.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/people/new" className="rounded-full bg-on-band px-5 py-2.5 font-semibold text-band hover:opacity-90">
              Thêm thông tin
            </Link>
            <Link href="/news/new" className="rounded-full border border-on-band/25 px-5 py-2.5 font-semibold hover:bg-on-band/10">
              Gửi bản tin
            </Link>
          </div>
        </div>
        <div className="md:px-10">
          <p className="text-sm text-on-band-soft">Người liên hệ</p>
          <p className="mt-2 text-xl font-bold">{clan?.contact_name || "Ban quản trị dòng họ"}</p>
          {clan?.contact_phone && (
            <a href={`tel:${clan.contact_phone.replace(/\s/g, "")}`} className="mt-4 inline-flex items-center gap-2 underline underline-offset-4">
              <IconPhone size={18} /> {clan.contact_phone}
            </a>
          )}
        </div>
        <div className="md:pl-10">
          <p className="text-sm text-on-band-soft">Nhà thờ họ</p>
          <p className="mt-2 flex gap-2 font-semibold">
            <IconPin size={18} className="mt-1 shrink-0" />
            <span>{clan?.ancestral_hall_address || "Chưa cập nhật địa chỉ"}</span>
          </p>
          {clan?.ancestor_memorial && (
            <p className="mt-3 flex gap-2 text-on-band-soft">
              <IconIncense size={18} className="mt-0.5 shrink-0" />
              <span>Giỗ tổ: {clan.ancestor_memorial}</span>
            </p>
          )}
        </div>
      </div>
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t border-on-band/15 px-5 py-6 text-sm text-on-band-soft">
        <span>© {year} {clanName}</span>
        <span>{clan?.tagline || "Uống nước nhớ nguồn"}</span>
      </div>
    </footer>
  );
}

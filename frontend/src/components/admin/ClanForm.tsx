"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, TextArea } from "@/components/ui/Field";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

type Clan = {
  name: string;
  tagline: string;
  intro_md: string;
  ancestral_hall_address: string;
  origin_place: string;
  ancestor_memorial: string;
  contact_name: string;
  contact_phone: string;
};

export function ClanForm({ initial }: { initial: Clan }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    const { error } = await api.PUT("/api/admin/clan", {
      body: {
        name: v.name.trim(),
        tagline: v.tagline.trim() || null,
        intro_md: v.intro_md.trim() || null,
        ancestral_hall_address: v.ancestral_hall_address.trim() || null,
        origin_place: v.origin_place.trim() || null,
        ancestor_memorial: v.ancestor_memorial.trim() || null,
        contact_name: v.contact_name.trim() || null,
        contact_phone: v.contact_phone.trim() || null,
      },
    });
    setPending(false);
    setMsg(error ? { kind: "error", text: errorMessage(error) } : { kind: "success", text: "Đã lưu. Các quản trị viên khác đã được thông báo." });
    if (!error) router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
      <Field label="Tên dòng họ" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={200} placeholder="Ví dụ: Họ Nguyễn làng Phú Mỹ" />
      <Field label="Câu khẩu hiệu (hiện ở trang chủ)" value={v.tagline} onChange={(e) => setV({ ...v, tagline: e.target.value })} maxLength={200} placeholder="Ví dụ: Uống nước nhớ nguồn" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Quê gốc" value={v.origin_place} onChange={(e) => setV({ ...v, origin_place: e.target.value })} maxLength={500} placeholder="Ví dụ: Làng Phú Mỹ, Hà Tĩnh" />
        <Field label="Ngày giỗ tổ" value={v.ancestor_memorial} onChange={(e) => setV({ ...v, ancestor_memorial: e.target.value })} maxLength={200} placeholder="Ví dụ: Mùng 10 tháng 3 âm lịch" />
      </div>
      <Field label="Địa chỉ nhà thờ họ" value={v.ancestral_hall_address} onChange={(e) => setV({ ...v, ancestral_hall_address: e.target.value })} maxLength={500} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Người liên hệ (trưởng họ…)" value={v.contact_name} onChange={(e) => setV({ ...v, contact_name: e.target.value })} maxLength={200} />
        <Field label="Số điện thoại liên hệ" value={v.contact_phone} onChange={(e) => setV({ ...v, contact_phone: e.target.value })} maxLength={50} inputMode="tel" />
      </div>
      <TextArea
        label="Giới thiệu"
        hint="Lịch sử dòng họ, gốc tích, gia huấn… Hỗ trợ Markdown đơn giản (dòng trống để xuống đoạn, **đậm**, - gạch đầu dòng)."
        value={v.intro_md}
        onChange={(e) => setV({ ...v, intro_md: e.target.value })}
        maxLength={20000}
        rows={12}
      />
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Button type="submit" disabled={pending || !v.name.trim()} className="self-start">
        {pending ? "Đang lưu…" : "Lưu"}
      </Button>
    </form>
  );
}

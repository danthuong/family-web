"use client";

import Link from "next/link";
import { useState } from "react";

import { PersonPicker } from "@/components/people/PersonPicker";
import { ClaimProfile } from "@/components/people/ProfileActions";
import type { PersonSummary } from "@/lib/person";

/** Tài khoản chưa gắn hồ sơ: tự tìm mình trong cây, hoặc thêm hồ sơ của mình. */
export function WhoAmI({ isAdmin }: { isAdmin: boolean }) {
  const [p, setP] = useState<PersonSummary | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-soft">
        Tìm tên bạn trong cây. Nếu có người trùng tên, xem năm sinh và cha mẹ để chọn đúng người.
      </p>
      <PersonPicker label="Tôi là" value={p} onChange={setP} />
      {p && (p.is_placeholder ? (
        <p className="text-sm text-ink-soft">Đây là người chưa rõ tên — hãy bổ sung thông tin cho hồ sơ này trước.</p>
      ) : (
        <ClaimProfile key={p.id} person={p} isAdmin={isAdmin} />
      ))}
      <div className="flex flex-col gap-1.5 border-t border-line pt-4 text-sm text-ink-soft">
        <p className="font-medium text-ink">Chưa có tên trong cây?</p>
        <p>
          Mở hồ sơ cha hoặc mẹ của bạn rồi chọn “Thêm con”. Nếu chỉ biết ông/bà hoặc cụ, chọn “Thêm cháu/chắt” ở hồ sơ
          người đó — các đời ở giữa sẽ được ghi là “Chưa rõ tên”. Đánh dấu “Đây là tôi” khi gửi.
        </p>
        <p>
          Không biết nối vào đâu?{" "}
          <Link href="/people/new?type=unattached" className="font-medium text-son underline">
            Thêm hồ sơ chưa rõ nhánh
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

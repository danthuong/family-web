"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PersonPicker } from "@/components/people/PersonPicker";
import { Button } from "@/components/ui/Button";
import type { PersonSummary } from "@/lib/person";

const RELATIONS = [
  { value: "child_of", label: "Con của", hint: "Biết cha hoặc mẹ trong cây." },
  { value: "spouse_of", label: "Vợ/chồng của", hint: "Dâu, rể hoặc vợ/chồng của người trong họ." },
  { value: "parent_of", label: "Cha/mẹ của", hint: "Thêm đời trên cho một người đã có." },
  { value: "descendant_of", label: "Cháu/chắt của", hint: "Chỉ biết ông bà hoặc cụ — đời ở giữa ghi là “Chưa rõ tên”." },
] as const;
type Rel = (typeof RELATIONS)[number]["value"];

/** Bước đầu khi thêm người: người mới liên quan tới ai trong cây, hoặc chưa biết. */
export function AddPersonChooser({ hasFounder, verb }: { hasFounder: boolean; verb: string }) {
  const router = useRouter();
  const [rel, setRel] = useState<Rel>("child_of");
  const [anchor, setAnchor] = useState<PersonSummary | null>(null);

  if (!hasFounder) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-6">
        <p>Cây chưa có ai. Hãy bắt đầu từ người xa nhất mà bạn biết (Thủy tổ).</p>
        <Link
          href="/people/new?type=root"
          className="press self-start rounded-full bg-son px-5 py-2.5 font-semibold text-on-son hover:bg-son-dark"
        >
          {verb} Thủy tổ
        </Link>
      </div>
    );
  }

  const current = RELATIONS.find((r) => r.value === rel)!;
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-6">
        <h2 className="text-xl font-bold tracking-tight">Người mới là ai trong họ?</h2>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Quan hệ">
          {RELATIONS.map((r) => (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={rel === r.value}
              onClick={() => setRel(r.value)}
              className={`press rounded-xl border px-4 py-3 text-left transition-colors ${
                rel === r.value ? "border-son bg-son/5" : "border-line hover:bg-paper-dark"
              }`}
            >
              <span className="block font-semibold">{r.label} …</span>
              <span className="block text-sm text-ink-soft">{r.hint}</span>
            </button>
          ))}
        </div>
        <PersonPicker
          label={`${current.label} (tìm người đã có trong cây)`}
          value={anchor}
          onChange={setAnchor}
        />
        <Button
          className="self-start"
          disabled={!anchor}
          onClick={() => anchor && router.push(`/people/new?type=${rel}&person=${anchor.id}`)}
        >
          Tiếp tục
        </Button>
      </section>

      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line p-6">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Chưa biết nối vào đâu?</p>
          <p className="text-sm text-ink-soft">
            Vẫn thêm được: người này vào “Nhánh chờ nối” và hiện trong danh sách thành viên, ban quản trị sẽ nối vào cây
            khi biết cha mẹ hoặc ông bà.
          </p>
        </div>
        <Link href="/people/new?type=unattached" className="press rounded-full border border-line px-5 py-2.5 font-semibold hover:bg-paper-dark">
          Thêm người chưa rõ nhánh
        </Link>
      </section>
    </div>
  );
}

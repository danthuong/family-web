"use client";

import Link from "next/link";

import type { components } from "@/lib/api/schema";

export type Issue = components["schemas"]["IssueOut"];

const STYLE = {
  error: { box: "border-red-300 bg-red-50 text-red-900", label: "Lỗi — phải sửa" },
  warning: { box: "border-amber-300 bg-amber-50 text-amber-950", label: "Cảnh báo" },
  info: { box: "border-line bg-paper text-ink-soft", label: "Lưu ý" },
} as const;

/** Danh sách lỗi/cảnh báo. Có `acked` thì hiện ô tick cho từng cảnh báo (dành cho admin). */
export function IssueList({
  issues,
  acked,
  onToggle,
  personNames = {},
}: {
  issues: Issue[];
  acked?: Set<string>;
  onToggle?: (key: string) => void;
  personNames?: Record<string, string>;
}) {
  if (issues.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {issues.map((i) => {
        const s = STYLE[i.severity as keyof typeof STYLE] ?? STYLE.info;
        const people = i.person_ids.filter((id) => personNames[id]);
        return (
          <li key={i.key} className={`rounded-lg border px-4 py-3 ${s.box}`}>
            <div className="flex items-start gap-3">
              {acked && i.severity === "warning" && (
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-son"
                  checked={acked.has(i.key)}
                  onChange={() => onToggle?.(i.key)}
                  aria-label="Đã kiểm tra cảnh báo này"
                />
              )}
              <div>
                <p className="text-xs font-semibold tracking-wide uppercase">{s.label}</p>
                <p>{i.message}</p>
                {people.length > 0 && (
                  <p className="mt-1 text-sm">
                    {people.map((id) => (
                      <Link key={id} href={`/people/${id}`} target="_blank" className="mr-3 underline">
                        Xem {personNames[id]}
                      </Link>
                    ))}
                  </p>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

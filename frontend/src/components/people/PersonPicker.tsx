"use client";

import { useEffect, useId, useState } from "react";

import { Avatar } from "@/components/people/Avatar";
import { api } from "@/lib/api/client";
import { personHint, type PersonSummary } from "@/lib/person";

/** Ô tìm & chọn một người đã có trong cây. */
export function PersonPicker({
  label,
  value,
  onChange,
  excludeIds = [],
  placeholder = "Gõ tên để tìm (không cần dấu)…",
}: {
  label: string;
  value: PersonSummary | null;
  onChange: (p: PersonSummary | null) => void;
  excludeIds?: string[];
  placeholder?: string;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PersonSummary[]>([]);

  // So sánh theo nội dung: mảng mới mỗi lần render không được làm chạy lại tìm kiếm.
  const excludeKey = excludeIds.join(",");
  useEffect(() => {
    const exclude = new Set(excludeKey.split(","));
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(async () => {
      const { data } = await api.GET("/api/people", { params: { query: { q: term, limit: 8 } } });
      setResults((data?.items ?? []).filter((p) => !exclude.has(p.id)));
    }, 250);
    return () => clearTimeout(t);
  }, [q, excludeKey]);

  if (value) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="font-medium">{label}</span>
        <div className="flex min-h-15 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2">
          <Avatar url={value.avatar_url} name={value.is_placeholder ? "?" : value.full_name} gender={value.gender} size={36} />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{value.full_name}</p>
            <p className="text-sm text-ink-soft">{personHint(value)}</p>
          </div>
          <button type="button" className="min-h-11 shrink-0 px-2 font-semibold text-son hover:underline" onClick={() => onChange(null)}>
            Đổi
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="min-h-15 w-full rounded-xl border border-line bg-surface px-4 py-3 text-base focus:border-ink-soft focus:ring-4 focus:ring-bronze/20 focus:outline-none"
      />
      {q.trim().length >= 2 && results.length > 0 && (
        <ul className="absolute top-full z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-surface shadow-lg">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-paper"
                onClick={() => {
                  onChange(p);
                  setQ("");
                  setResults([]);
                }}
              >
                <Avatar url={p.avatar_url} name={p.is_placeholder ? "?" : p.full_name} gender={p.gender} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{p.full_name}</span>
                    {(p.namesake_count ?? 0) > 0 && (
                      <span className="rounded-full bg-bronze/15 px-2 py-0.5 text-xs font-semibold text-bronze">
                        Trùng tên — xem kỹ cha mẹ
                      </span>
                    )}
                  </span>
                  <span className="block text-sm text-ink-soft">{personHint(p)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";

import { IconSliders } from "@/components/site/Icons";
import { TEXT_COOKIE, THEME_COOKIE, type TextPref, type ThemePref } from "@/lib/constants";

const YEAR = 60 * 60 * 24 * 365;

function setCookie(name: string, value: string | null) {
  document.cookie = value
    ? `${name}=${value}; Path=/; Max-Age=${YEAR}; SameSite=Lax`
    : `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function readTheme(): ThemePref {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "auto";
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold text-ink-soft">{label}</legend>
      <div className="grid grid-flow-col gap-1 rounded-full bg-paper-dark p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
              value === o.value ? "shadow-soft bg-surface text-ink" : "text-ink-soft hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Nút cài đặt hiển thị: Sáng / Tối / Tự động và cỡ chữ. Lưu vào cookie để server render đúng. */
export function ThemeSettings() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePref>("auto");
  const [text, setText] = useState<TextPref>("normal");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function changeTheme(v: ThemePref) {
    setTheme(v);
    const root = document.documentElement;
    if (v === "auto") delete root.dataset.theme;
    else root.dataset.theme = v;
    setCookie(THEME_COOKIE, v === "auto" ? null : v);
  }

  function changeText(v: TextPref) {
    setText(v);
    const root = document.documentElement;
    if (v === "large") root.dataset.text = "large";
    else delete root.dataset.text;
    setCookie(TEXT_COOKIE, v === "large" ? "large" : null);
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label="Cài đặt hiển thị"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            // Đồng bộ với thuộc tính đang có trên <html> mỗi lần mở bảng.
            setTheme(readTheme());
            setText(document.documentElement.dataset.text === "large" ? "large" : "normal");
          }
          setOpen(!open);
        }}
        className="flex size-10 items-center justify-center rounded-full text-ink hover:bg-paper-dark"
      >
        <IconSliders />
      </button>
      {open && (
        <div className="shadow-soft absolute right-0 z-50 mt-2 flex w-72 flex-col gap-5 rounded-3xl border border-line bg-surface p-5">
          <Segmented
            label="Giao diện"
            value={theme}
            onChange={changeTheme}
            options={[
              { value: "light", label: "Sáng" },
              { value: "dark", label: "Tối" },
              { value: "auto", label: "Tự động" },
            ]}
          />
          <Segmented
            label="Cỡ chữ"
            value={text}
            onChange={changeText}
            options={[
              { value: "normal", label: "Vừa" },
              { value: "large", label: "Lớn" },
            ]}
          />
        </div>
      )}
    </div>
  );
}

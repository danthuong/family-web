"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { IconSliders } from "@/components/site/Icons";
import { TEXT_COOKIE, THEME_COOKIE, THEME_FADE_EVENT, type TextPref, type ThemePref } from "@/lib/constants";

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

const isDark = (v: ThemePref) =>
  v === "auto" ? window.matchMedia("(prefers-color-scheme: dark)").matches : v === "dark";

/**
 * Đổi giao diện bằng cách tan dần cả trang (nền, chữ, thẻ, tranh nhà thờ, cây gia phả) thay vì đổi phụt một cái.
 * Trình duyệt chụp trang cũ rồi mờ dần sang trang mới đang chạy, nên không phải tô lại từng nét của tranh.
 * Trình duyệt cũ không hỗ trợ, hoặc người dùng chọn giảm chuyển động: đổi ngay. Thời lượng ở globals.css.
 */
function fadePage(apply: () => void) {
  if (!("startViewTransition" in document) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    apply();
    return;
  }
  window.dispatchEvent(new Event(THEME_FADE_EVENT)); // tranh nhà thờ lướt chậm lại để hình cũ và mới không lệch nhau
  // Bấm liên tục thì lần trước bị bỏ ngang, không phải lỗi.
  document.startViewTransition(apply).ready.catch(() => {});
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
    const onDown = (e: MouseEvent) => {
      // Trong lúc trang đang tan màu, trình duyệt báo mọi cú bấm là bấm vào <html>: không phải bấm ra ngoài bảng.
      if (e.target === document.documentElement) return;
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    // Bắt từ ngoài vào (capture): khung cây gia phả chặn sự kiện chuột bên trong nó.
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function changeTheme(v: ThemePref) {
    const root = document.documentElement;
    const apply = () => {
      flushSync(() => setTheme(v));
      if (v === "auto") delete root.dataset.theme;
      else root.dataset.theme = v;
    };
    if (isDark(readTheme()) === isDark(v)) apply();
    else fadePage(apply);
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

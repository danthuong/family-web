"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { IconArrowRight, IconClose } from "@/components/site/Icons";
import { formatBytes, type MediaOut } from "@/lib/media";

/**
 * Lưới ảnh + danh sách tài liệu. Bấm ảnh để xem lớn (phím ← → để chuyển, Esc để đóng).
 * `linkDetails`: hiện liên kết tới trang chi tiết của từng ảnh trong thư viện.
 */
export function MediaGallery({ items, linkDetails = true }: { items: MediaOut[]; linkDetails?: boolean }) {
  const images = items.filter((m) => m.kind === "image");
  const docs = items.filter((m) => m.kind === "document");
  const [open, setOpen] = useState<number | null>(null);

  const close = useCallback(() => setOpen(null), []);
  const step = useCallback(
    (d: number) => setOpen((i) => (i === null ? i : (i + d + images.length) % images.length)),
    [images.length],
  );

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, close, step]);

  const current = open === null ? null : images[open];

  return (
    <div className="flex flex-col gap-6">
      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {images.map((m, i) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => setOpen(i)}
                className="group block w-full overflow-hidden rounded-2xl border border-line bg-paper-dark focus-visible:ring-4 focus-visible:ring-bronze/40 focus-visible:outline-none"
                aria-label={`Xem lớn: ${m.caption || m.filename || "ảnh"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn */}
                <img
                  src={m.thumb_url ?? m.file_url}
                  alt={m.caption || m.filename || "Ảnh"}
                  loading="lazy"
                  className="aspect-square w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
                />
              </button>
              {m.caption && <p className="mt-1.5 line-clamp-2 text-sm text-ink-soft">{m.caption}</p>}
            </li>
          ))}
        </ul>
      )}

      {docs.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {docs.map((m) => (
            <li key={m.id} className="flex items-center gap-4 px-5 py-4">
              <span className="rounded-lg bg-son px-2 py-1 text-xs font-bold text-on-son">PDF</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{m.caption || m.filename}</span>
                <span className="text-sm text-ink-soft">
                  {m.caption && m.filename ? `${m.filename} · ` : ""}
                  {formatBytes(m.size)}
                </span>
              </span>
              <a href={m.file_url} className="press rounded-full border border-line px-4 py-2 font-semibold hover:bg-paper-dark">
                Tải về
              </a>
            </li>
          ))}
        </ul>
      )}

      {current && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={current.caption || current.filename || "Xem ảnh"}
          className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white"
          onClick={close}
        >
          <div className="flex items-center justify-between gap-4 p-4 text-sm" onClick={(e) => e.stopPropagation()}>
            <span className="text-white/70 tabular-nums">
              {open! + 1} / {images.length}
            </span>
            <span className="flex items-center gap-2">
              <a href={`${current.file_url}?download=true`} className="rounded-full border border-white/30 px-4 py-2 font-semibold hover:bg-white/10">
                Tải về
              </a>
              {linkDetails && (
                <Link href={`/media/${current.id}`} className="rounded-full border border-white/30 px-4 py-2 font-semibold hover:bg-white/10">
                  Chi tiết
                </Link>
              )}
              <button type="button" onClick={close} aria-label="Đóng" className="flex size-10 items-center justify-center rounded-full hover:bg-white/10">
                <IconClose />
              </button>
            </span>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn */}
            <img
              src={current.file_url}
              alt={current.caption || current.filename || "Ảnh"}
              className="max-h-full max-w-full object-contain"
              onClick={(e) => e.stopPropagation()}
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Ảnh trước"
                  onClick={(e) => {
                    e.stopPropagation();
                    step(-1);
                  }}
                  className="absolute left-3 flex size-12 rotate-180 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
                >
                  <IconArrowRight />
                </button>
                <button
                  type="button"
                  aria-label="Ảnh sau"
                  onClick={(e) => {
                    e.stopPropagation();
                    step(1);
                  }}
                  className="absolute right-3 flex size-12 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
                >
                  <IconArrowRight />
                </button>
              </>
            )}
          </div>
          {(current.caption || current.people.length > 0) && (
            <div className="p-5 text-center" onClick={(e) => e.stopPropagation()}>
              {current.caption && <p className="text-lg">{current.caption}</p>}
              {current.people.length > 0 && (
                <p className="mt-1 text-sm text-white/70">{current.people.map((p) => p.full_name).join(", ")}</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

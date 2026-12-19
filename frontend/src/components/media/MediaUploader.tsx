"use client";

import { useEffect, useId, useRef, useState, type DragEvent } from "react";

import { IconClose, IconImage } from "@/components/site/Icons";
import { ANY_ACCEPT, IMAGE_ACCEPT, formatBytes, type MediaOut } from "@/lib/media";
import { uploadFile } from "@/lib/upload";

export type Attached = { media: MediaOut; caption: string };

type Inflight = { key: string; name: string; stage: string; error?: string };

const STAGE_LABEL: Record<string, string> = {
  resize: "Đang chuẩn bị…",
  upload: "Đang tải lên…",
  process: "Đang xử lý…",
};

/**
 * Chọn / kéo thả ảnh (và PDF nếu cho phép), tải lên ngay, hiện ô xem trước.
 * File đã tải lên nhưng chưa được duyệt chỉ người tải và ban quản trị xem được.
 */
export function MediaUploader({
  label,
  hint,
  value,
  onChange,
  multiple = true,
  allowDocuments = false,
  withCaptions = false,
  max = 30,
  onBusyChange,
}: {
  label: string;
  hint?: string;
  value: Attached[];
  onChange: (next: Attached[]) => void;
  multiple?: boolean;
  allowDocuments?: boolean;
  withCaptions?: boolean;
  max?: number;
  onBusyChange?: (busy: boolean) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [inflight, setInflight] = useState<Inflight[]>([]);
  const [drag, setDrag] = useState(false);
  // Giữ danh sách mới nhất để các upload chạy nối tiếp không ghi đè lên nhau.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const room = multiple ? max - value.length - inflight.filter((f) => !f.error).length : 1;

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list).slice(0, Math.max(room, 0));
    if (!files.length) return;
    const jobs = files.map((f) => ({ key: `${f.name}-${f.size}-${Math.random()}`, name: f.name, stage: "resize", file: f }));
    setInflight((s) => [...s, ...jobs.map((j) => ({ key: j.key, name: j.name, stage: j.stage }))]);
    onBusyChange?.(true);
    for (const job of jobs) {
      try {
        const media = await uploadFile(job.file, (stage) =>
          setInflight((s) => s.map((x) => (x.key === job.key ? { ...x, stage } : x))),
        );
        const next = multiple ? [...latest.current, { media, caption: "" }] : [{ media, caption: "" }];
        latest.current = next;
        onChange(next);
        setInflight((s) => s.filter((x) => x.key !== job.key));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Không tải lên được.";
        setInflight((s) => s.map((x) => (x.key === job.key ? { ...x, error: msg } : x)));
      }
    }
    onBusyChange?.(false);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
  }

  function remove(mediaId: string) {
    onChange(value.filter((a) => a.media.id !== mediaId));
  }

  function setCaption(mediaId: string, caption: string) {
    onChange(value.map((a) => (a.media.id === mediaId ? { ...a, caption } : a)));
  }

  const showDrop = multiple ? room > 0 : value.length === 0;

  return (
    <div className="flex flex-col gap-2">
      <span id={`${id}-label`} className="font-medium">
        {label}
      </span>
      {hint && <p className="-mt-1 text-sm text-ink-soft">{hint}</p>}

      {(value.length > 0 || inflight.length > 0) && (
        <ul className={`grid gap-3 ${multiple ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1"}`}>
          {value.map(({ media, caption }) => (
            <li key={media.id} className="flex flex-col gap-2">
              <div className="group relative overflow-hidden rounded-2xl border border-line bg-paper-dark">
                {media.kind === "image" && media.thumb_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn
                  <img src={media.thumb_url} alt={caption || media.filename || "Ảnh"} className={`w-full object-cover ${multiple ? "aspect-square" : "aspect-[16/9]"}`} />
                ) : (
                  <div className="flex aspect-square flex-col items-center justify-center gap-2 p-3 text-center">
                    <span className="rounded-lg bg-son px-2 py-1 text-xs font-bold text-on-son">PDF</span>
                    <span className="line-clamp-2 text-sm font-medium break-all">{media.filename}</span>
                    <span className="text-xs text-ink-soft">{formatBytes(media.size)}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => remove(media.id)}
                  aria-label={`Bỏ ${media.filename ?? "file"}`}
                  className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <IconClose size={18} />
                </button>
              </div>
              {withCaptions && (
                <input
                  value={caption}
                  onChange={(e) => setCaption(media.id, e.target.value)}
                  maxLength={1000}
                  placeholder="Chú thích (ai, ở đâu…)"
                  aria-label={`Chú thích cho ${media.filename ?? "ảnh"}`}
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm focus:border-ink-soft focus:ring-4 focus:ring-bronze/20 focus:outline-none"
                />
              )}
            </li>
          ))}
          {inflight.map((f) => (
            <li
              key={f.key}
              className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-3 text-center text-sm ${multiple ? "aspect-square" : "aspect-[16/9]"} ${f.error ? "border-danger text-danger" : "border-line text-ink-soft"}`}
            >
              <span className="line-clamp-1 font-medium break-all">{f.name}</span>
              <span role={f.error ? "alert" : "status"}>{f.error ?? STAGE_LABEL[f.stage]}</span>
              {f.error && (
                <button type="button" className="underline" onClick={() => setInflight((s) => s.filter((x) => x.key !== f.key))}>
                  Bỏ qua
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {showDrop && (
        <label
          htmlFor={id}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors ${drag ? "border-son bg-son/5" : "border-line bg-paper-dark hover:border-ink-soft"}`}
        >
          <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface">
            <IconImage size={22} />
          </span>
          <span className="font-semibold">{multiple ? "Chọn ảnh hoặc kéo thả vào đây" : "Chọn ảnh"}</span>
          <span className="text-sm text-ink-soft">
            {allowDocuments ? "Ảnh (JPG, PNG, HEIC…) hoặc PDF" : "JPG, PNG, HEIC…"}, tối đa 15MB mỗi file
            {multiple ? `, tối đa ${max} file` : ""}
          </span>
          <input
            ref={input}
            id={id}
            type="file"
            className="sr-only"
            aria-labelledby={`${id}-label`}
            accept={allowDocuments ? ANY_ACCEPT : IMAGE_ACCEPT}
            multiple={multiple}
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

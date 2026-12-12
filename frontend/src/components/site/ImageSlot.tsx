import { IconImage } from "@/components/site/Icons";

/**
 * Ảnh trang trí hoặc ô giữ chỗ khi chưa có ảnh.
 * `hint` (đường dẫn file + kích thước) chỉ truyền vào cho admin để họ biết cần chuẩn bị ảnh gì.
 */
export function ImageSlot({
  src,
  alt,
  label,
  hint,
  className = "",
  imgClassName = "",
}: {
  src?: string | null;
  alt: string;
  label?: string;
  hint?: string | null;
  className?: string;
  imgClassName?: string;
}) {
  if (src) {
    return (
      <div className={`overflow-hidden ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ảnh tĩnh trong public/, kích thước tuỳ người đặt */}
        <img src={src} alt={alt} className={`h-full w-full object-cover ${imgClassName}`} />
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={alt}
      className={`relative flex items-center justify-center overflow-hidden bg-paper-dark ${className}`}
    >
      {/* hoa văn chấm nhẹ để ô trống vẫn có chất liệu */}
      <div
        aria-hidden
        className="absolute inset-0 opacity-60"
        style={{ backgroundImage: "radial-gradient(var(--line) 1.2px, transparent 1.2px)", backgroundSize: "18px 18px" }}
      />
      <div className="relative flex max-w-xs flex-col items-center gap-2 px-6 text-center text-ink-soft">
        <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface">
          <IconImage size={22} />
        </span>
        {label && <span className="text-sm font-semibold text-ink">{label}</span>}
        {hint && <span className="text-xs leading-snug">{hint}</span>}
      </div>
    </div>
  );
}

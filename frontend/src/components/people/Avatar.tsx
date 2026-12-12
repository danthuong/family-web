import type { Gender } from "@/lib/person";

export function Avatar({
  url,
  name,
  gender,
  size = 48,
}: {
  url?: string | null;
  name: string;
  gender: Gender;
  size?: number;
}) {
  const initial = name.trim().split(/\s+/).pop()?.[0]?.toUpperCase() ?? "?";
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- ảnh qua URL ký ngắn hạn của R2, không qua next/image
      <img
        src={url}
        alt={name}
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  const tone =
    gender === "female"
      ? "bg-son/15 text-son-dark"
      : gender === "male"
        ? "bg-wood/15 text-wood"
        : "bg-paper-dark text-ink-soft";
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full font-serif font-semibold ${tone}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {initial}
    </span>
  );
}

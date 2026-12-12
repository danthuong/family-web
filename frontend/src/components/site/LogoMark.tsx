/** Logo: ảnh admin đặt vào public/images/public/logo.*, hoặc biểu tượng cây mặc định. */
export function LogoMark({ src, size = 36 }: { src: string | null; size?: number }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- ảnh tĩnh nhỏ
    return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-xl object-contain" style={{ width: size, height: size }} />;
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-xl bg-son text-on-son"
      style={{ width: size, height: size }}
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22v-8M12 14 7.5 10.5M12 14l4.5-3.5M12 10V6" />
        <circle cx="12" cy="4.5" r="2" fill="currentColor" stroke="none" />
        <circle cx="6.5" cy="9.5" r="2" fill="currentColor" stroke="none" />
        <circle cx="17.5" cy="9.5" r="2" fill="currentColor" stroke="none" />
        <path d="M8 22h8" />
      </svg>
    </span>
  );
}

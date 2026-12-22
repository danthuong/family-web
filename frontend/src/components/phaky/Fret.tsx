/** Khung hồi văn (chữ công gấp khúc) quanh trang bìa và phả đồ. Đơn vị: mm. */
const U = 8; // một nhịp hoa văn, cũng là bề rộng dải

export function FretFrame({ w, h }: { w: number; h: number }) {
  // Số nhịp nguyên trên mỗi cạnh; phần dư chia đều ra lề.
  const nx = Math.floor((w - 12) / U);
  const ny = Math.floor((h - 12) / U);
  const W = nx * U;
  const H = ny * U;
  const key = (n: number) =>
    Array.from({ length: n }, (_, i) => `M${i * U + 1} 6.4 V1.6 H${i * U + 7} V5 H${i * U + 3.2} V3.3 H${i * U + 5}`).join(" ");
  const corner = "M1.6 1.6 H6.4 V6.4 H1.6 Z M3.2 3.2 H4.8 V4.8 H3.2 Z";
  const top = key(nx - 2);
  const side = key(ny - 2);
  return (
    <g transform={`translate(${(w - W) / 2} ${(h - H) / 2})`} fill="none" stroke="#b3261e" strokeWidth={0.75} strokeLinejoin="miter">
      <rect width={W} height={H} strokeWidth={0.9} />
      <rect x={U} y={U} width={W - 2 * U} height={H - 2 * U} strokeWidth={0.45} />
      <path d={top} transform={`translate(${U} 0)`} />
      <path d={top} transform={`translate(${W - U} ${H}) rotate(180)`} />
      <path d={side} transform={`translate(${W} ${U}) rotate(90)`} />
      <path d={side} transform={`translate(0 ${H - U}) rotate(-90)`} />
      {[
        [0, 0],
        [W - U, 0],
        [0, H - U],
        [W - U, H - U],
      ].map(([x, y]) => (
        <path key={`${x}-${y}`} d={corner} transform={`translate(${x} ${y})`} />
      ))}
    </g>
  );
}

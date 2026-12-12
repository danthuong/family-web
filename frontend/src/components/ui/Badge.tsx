import type { ReactNode } from "react";

const STYLES = {
  neutral: "bg-paper-dark text-ink-soft",
  son: "bg-son/10 text-son-dark",
  bronze: "bg-bronze/20 text-wood",
  green: "bg-emerald-100 text-emerald-900",
  red: "bg-red-100 text-red-900",
};

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof STYLES; children: ReactNode }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${STYLES[tone]}`}>{children}</span>;
}

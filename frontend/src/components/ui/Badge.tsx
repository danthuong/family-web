import type { ReactNode } from "react";

const STYLES = {
  neutral: "bg-paper-dark text-ink-soft",
  son: "bg-son/10 text-son",
  bronze: "bg-bronze/20 text-wood",
  green: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  red: "bg-danger/12 text-danger",
};

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof STYLES; children: ReactNode }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLES[tone]}`}>{children}</span>;
}

import type { ReactNode } from "react";

const STYLES = {
  error: "border-danger/30 bg-danger/8 text-danger",
  success: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  info: "border-line bg-paper-dark text-ink",
};

export function Alert({ kind, children }: { kind: keyof typeof STYLES; children: ReactNode }) {
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`rounded-2xl border px-4 py-3 ${STYLES[kind]}`}>
      {children}
    </div>
  );
}

import type { ReactNode } from "react";

const STYLES = {
  error: "border-son/30 bg-son/5 text-son-dark",
  success: "border-emerald-700/30 bg-emerald-50 text-emerald-900",
  info: "border-bronze/40 bg-bronze/10 text-ink",
};

export function Alert({ kind, children }: { kind: keyof typeof STYLES; children: ReactNode }) {
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 ${STYLES[kind]}`}>
      {children}
    </div>
  );
}

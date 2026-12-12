import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="shadow-soft rounded-3xl border border-line bg-surface p-6 sm:p-8">
      {title && <h1 className="mb-6 text-3xl font-extrabold tracking-tight">{title}</h1>}
      {children}
    </section>
  );
}

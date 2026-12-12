import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-6 shadow-sm sm:p-8">
      {title && <h1 className="mb-6 font-serif text-2xl font-semibold text-son">{title}</h1>}
      {children}
    </section>
  );
}

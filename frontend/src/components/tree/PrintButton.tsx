"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="press rounded-full bg-son px-6 py-3 font-semibold text-on-son hover:bg-son-dark"
    >
      In / Lưu PDF
    </button>
  );
}

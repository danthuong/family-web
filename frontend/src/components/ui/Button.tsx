import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost";

const STYLES: Record<Variant, string> = {
  primary: "bg-son text-on-son hover:bg-son-dark disabled:opacity-50",
  secondary: "border border-line bg-surface text-ink hover:bg-paper-dark disabled:opacity-60",
  ghost: "text-son hover:bg-paper-dark disabled:opacity-60",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={`inline-flex min-h-12 items-center justify-center rounded-full px-6 text-base font-semibold transition-colors disabled:cursor-not-allowed ${STYLES[variant]} ${className}`}
      {...props}
    />
  );
}

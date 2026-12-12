import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";

const INPUT =
  "w-full rounded-lg border border-line bg-white px-4 py-3 text-base text-ink placeholder:text-ink-soft/60 focus:border-bronze focus:outline-none";

export function Field({
  label,
  hint,
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input id={id} className={`${INPUT} ${className}`} {...props} />
      {hint && <p className="text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}

export function TextArea({
  label,
  hint,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <textarea id={id} className={`${INPUT} min-h-28`} {...props} />
      {hint && <p className="text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}

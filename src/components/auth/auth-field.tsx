import type { InputHTMLAttributes } from "react";

export type AuthFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className"> & {
  id: string;
  label: string;
  error?: string | null;
};

export function AuthField({ id, label, error, ...inputProps }: AuthFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        {...inputProps}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? errorId : undefined}
        className={`border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm transition-colors outline-none ${
          error ? "border-accent" : ""
        }`}
      />
      {error ? (
        <p id={errorId} role="alert" className="text-accent mt-1.5 text-xs leading-5">
          {error}
        </p>
      ) : null}
    </div>
  );
}

"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

import type { ActionState } from "@/app/actions";

const inputClass =
  "w-full rounded-md border border-edge bg-ink px-3 py-2 text-sm text-white placeholder:text-muted/70 focus:border-accent-dim focus:outline-none";

export function Field({
  label,
  name,
  type = "text",
  placeholder,
  defaultValue,
  hint,
  required,
}: {
  label: string;
  name: string;
  type?: string;
  placeholder?: string;
  defaultValue?: string | number;
  hint?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input
        className={inputClass}
        name={name}
        type={type}
        placeholder={placeholder}
        defaultValue={defaultValue}
        required={required}
      />
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

export function Select({
  label,
  name,
  options,
  defaultValue,
  hint,
}: {
  label: string;
  name: string;
  options: Array<{ value: string; label: string }>;
  defaultValue?: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <select className={inputClass} name={name} defaultValue={defaultValue}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

export function Check({
  label,
  name,
  defaultChecked,
  hint,
}: {
  label: string;
  name: string;
  defaultChecked?: boolean;
  hint?: string;
}) {
  return (
    <label className="flex items-start gap-2.5 py-1">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 h-4 w-4 rounded border-edge bg-ink accent-[var(--color-accent)]"
      />
      <span>
        <span className="block text-sm text-white">{label}</span>
        {hint && <span className="block text-[11px] leading-snug text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Submit({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "danger";
}) {
  const { pending } = useFormStatus();
  const toneClass =
    tone === "danger"
      ? "border-danger/50 text-danger hover:bg-danger/10"
      : "border-accent-dim text-accent hover:bg-accent-dim/25";
  return (
    <button
      type="submit"
      disabled={pending}
      className={`rounded-md border px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${toneClass}`}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

/**
 * A form bound to a server action, rendering whatever the action reported.
 *
 * Actions here return a result instead of throwing, so the server's own message
 * survives — the 409 that refuses to delete an unexported domain says exactly what
 * to do about it, and an error boundary would have thrown that away.
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  tone = "default",
  hidden,
  className = "",
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  children?: ReactNode;
  submitLabel: string;
  tone?: "default" | "danger";
  hidden?: Record<string, string | undefined>;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, null);

  return (
    <form action={formAction} className={`space-y-3 ${className}`}>
      {Object.entries(hidden ?? {}).map(([name, value]) =>
        value === undefined ? null : (
          <input key={name} type="hidden" name={name} value={value} />
        ),
      )}
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Submit tone={tone}>{submitLabel}</Submit>
        {state && !state.ok && (
          <span className="text-xs text-danger">
            {state.code ? `${state.code}: ` : ""}
            {state.message}
          </span>
        )}
        {state?.ok && <span className="text-xs text-accent">{state.message}</span>}
      </div>
    </form>
  );
}

import { LoaderCircle, Save } from "lucide-react";
import type { ReactNode } from "react";

type SettingsSaveBarProps = {
  label: string;
  saving: boolean;
  disabled?: boolean;
  hint?: ReactNode;
  children?: ReactNode;
} & ({ onSave: () => void; form?: never } | { form: string; onSave?: never });

/** Keep actions inside the dialog but outside its scrolling fields. */
export function SettingsSaveBar({
  label,
  saving,
  disabled,
  hint,
  children,
  form,
  onSave,
}: SettingsSaveBarProps) {
  return (
    <div className="mx-3 my-2.5 shrink-0 md:mx-5 md:mb-4">
      <div className="siq-float mx-auto flex max-w-3xl items-center justify-end gap-2 rounded-[var(--siq-r-lg)] p-2">
        {hint && (
          <span dir="auto" className="mr-auto min-w-0 truncate px-2 text-xs text-[var(--siq-text-2)]">
            {hint}
          </span>
        )}
        {children}
        <button
          type={onSave ? "button" : "submit"}
          form={form}
          onClick={onSave}
          disabled={saving || disabled}
          aria-busy={saving}
          className="siq-cta inline-flex h-9 shrink-0 select-none items-center justify-center gap-2 pl-3 pr-4 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-not-allowed pointer-coarse:h-12"
        >
          {saving ? (
            <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
          ) : (
            <Save aria-hidden className="size-4" />
          )}
          <span className="grid">
            <span className={`col-start-1 row-start-1 ${saving ? "invisible" : ""}`}>{label}</span>
            <span className={`col-start-1 row-start-1 ${saving ? "" : "invisible"}`}>Saving…</span>
          </span>
        </button>
      </div>
    </div>
  );
}

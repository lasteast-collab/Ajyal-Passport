import { useEffect, useRef, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useI18n } from '../lib/i18n';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Spinner({ className = '' }: { className?: string }) {
  return <span role="status" aria-live="polite" className={cx('inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />;
}
export function PageLoader() {
  const { t } = useI18n();
  return <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-navy-600"><Spinner className="h-8 w-8" /><span>{t('loading')}</span></div>;
}
export function Button({ variant = 'primary', size, loading, children, className, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'turq' | 'gold' | 'ghost' | 'outline' | 'danger'; size?: 'sm'; loading?: boolean }) {
  return (
    <button {...rest} disabled={rest.disabled || loading} className={cx(`btn-${variant}`, size === 'sm' && 'btn-sm', className)}>
      {loading && <Spinner className="h-4 w-4" />}{children}
    </button>
  );
}
export function Card({ children, className = '', ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cx('card', className)}>{children}</div>;
}
export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cx('block', className)}><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>;
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx('input', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx('input', p.className)} />;
export const Select = ({ children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx('input pe-8', p.className)}>{children}</select>;

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex cursor-pointer items-center justify-between gap-4 py-2', disabled && 'opacity-50')}>
      <span className="text-sm text-navy-800">{label}</span>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-turq-500' : 'bg-slate-300')}>
        <span className={cx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', checked ? 'start-[1.375rem]' : 'start-0.5')} />
      </button>
    </label>
  );
}
export function ProgressBar({ value, className = '', color = 'bg-turq-500' }: { value: number; className?: string; color?: string }) {
  return (
    <div className={cx('h-3 w-full overflow-hidden rounded-full bg-navy-100', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full transition-all duration-700', color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}
        className={cx('anim-slide-up flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl', wide ? 'sm:max-w-4xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between gap-4 border-b border-navy-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-navy-900">{title}</h2>
          <button onClick={onClose} className="btn-ghost btn-sm" aria-label={t('close')}>✕</button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-navy-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
export function ErrorBox({ children }: { children: ReactNode }) {
  return children ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{children}</div> : null;
}
export function InfoBox({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'success' }) {
  const c = { info: 'border-turq-200 bg-turq-50 text-turq-900', warn: 'border-gold-200 bg-gold-50 text-gold-900', success: 'border-emerald-200 bg-emerald-50 text-emerald-900' }[tone];
  return <div className={cx('rounded-xl border px-4 py-3 text-sm', c)}>{children}</div>;
}
export function EmptyState({ icon = '🧭', children }: { icon?: string; children: ReactNode }) {
  return <div className="flex flex-col items-center gap-2 py-10 text-center text-slate-500"><span className="text-4xl" aria-hidden>{icon}</span><div>{children}</div></div>;
}
export function StatCard({ label, value, icon, accent = 'text-navy-800' }: { label: ReactNode; value: ReactNode; icon?: ReactNode; accent?: string }) {
  return (
    <Card className="flex flex-col items-start gap-2 p-3 sm:flex-row sm:items-center sm:gap-3 sm:p-4">
      {icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-lg sm:h-11 sm:w-11 sm:text-xl" aria-hidden>{icon}</span>}
      <div className="min-w-0"><div className={cx('text-xl font-bold leading-tight sm:text-2xl', accent)}>{value}</div><div className="text-xs leading-snug text-slate-500">{label}</div></div>
    </Card>
  );
}
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl bg-navy-50 p-1">
      {tabs.map((tb) => (
        <button key={tb.id} role="tab" aria-selected={value === tb.id} onClick={() => onChange(tb.id)}
          className={cx('whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition', value === tb.id ? 'bg-white text-navy-900 shadow-sm' : 'text-navy-600 hover:text-navy-900')}>
          {tb.label}
        </button>
      ))}
    </div>
  );
}
/** Edits a {en, ar, he} translatable value with three inputs. */
export function TrInput({ value, onChange, multiline, label }: { value: Record<string, string> | null | undefined; onChange: (v: Record<string, string>) => void; multiline?: boolean; label: ReactNode }) {
  const v = value ?? {};
  const Comp = multiline ? Textarea : Input;
  return (
    <fieldset className="space-y-1.5">
      <legend className="label">{label}</legend>
      {(['ar', 'he', 'en'] as const).map((l) => (
        <div key={l} className="flex items-start gap-2">
          <span className="mt-2.5 w-7 shrink-0 text-center text-[11px] font-bold uppercase text-slate-400">{l}</span>
          <Comp dir={l === 'en' ? 'ltr' : 'rtl'} value={v[l] ?? ''} onChange={(e) => onChange({ ...v, [l]: e.target.value })} />
        </div>
      ))}
    </fieldset>
  );
}

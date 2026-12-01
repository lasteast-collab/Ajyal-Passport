import { forwardRef } from 'react';
import type { PassportData } from '../lib/types';
import { useI18n } from '../lib/i18n';
import { AppMark, Flag } from './Brand';

/** Official certificate, laid out at A4 landscape (1123×794 px). */
export const Certificate = forwardRef<HTMLDivElement, { p: PassportData }>(function Certificate({ p }, ref) {
  const { t, tr, fmtDate } = useI18n();
  const last = [...p.stamps].sort((a, b) => b.awarded_at.localeCompare(a.awarded_at))[0];
  return (
    <div ref={ref} className="relative h-[794px] w-[1123px] overflow-hidden bg-[#fbf8ef] p-10 text-navy-900">
      <div className="guilloche absolute inset-0 opacity-60" />
      <div className="absolute inset-5 rounded-[24px] border-[6px] border-double border-gold-500" />
      <div className="absolute inset-9 rounded-[18px] border border-navy-300" />
      <div className="relative flex h-full flex-col items-center justify-between px-16 py-10 text-center">
        <div className="flex w-full items-center justify-between">
          <AppMark size={120} />
          <div className="min-w-0 flex-1 px-6">
            <div className="font-display text-lg tracking-[0.25em] text-navy-600">{t('school')} · {t('city')}</div>
            <h1 className="gold-foil mt-2 whitespace-nowrap font-display text-[2.6rem] font-bold leading-tight tracking-[0.06em]">{t('certificate_title')}</h1>
          </div>
          <div className="w-[120px] shrink-0" />
        </div>
        <div className="space-y-3">
          <p className="text-xl text-navy-600">{t('certificate_body')}</p>
          <p className="font-display text-5xl font-bold text-navy-900">{p.student.first_name} {p.student.last_name}</p>
          <p className="text-sm text-slate-500">{t('passport_no')} {p.student.passport_number} · {p.student.classes.map((c) => c.name).join(', ')}</p>
          <p className="text-xl text-navy-600">{t('certificate_completed')}</p>
          <p className="text-3xl font-bold text-turq-700">{p.event ? tr(p.event.name) : ''}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {p.stamps.map((s) => <Flag key={s.id} iso2={s.country.iso2} className="h-9 w-12" />)}
        </div>
        <div className="grid w-full grid-cols-4 gap-4">
          {[[t('certificate_countries'), p.totals.required_done], [t('certificate_stamps'), p.totals.stamps], [t('certificate_score'), p.totals.points],
            [t('certificate_date'), last ? fmtDate(last.awarded_at) : '—']].map(([k, v]) => (
            <div key={String(k)} className="rounded-2xl bg-white/80 p-3 ring-1 ring-navy-100"><div className="text-2xl font-bold text-navy-900">{v}</div><div className="text-xs text-navy-500">{k}</div></div>
          ))}
        </div>
        <div className="flex w-full items-end justify-between">
          <div className="w-56 border-t-2 border-navy-300 pt-1 text-sm text-navy-600">{t('principal')}</div>
          <div className="font-display text-sm tracking-[0.3em] text-gold-600">AJYAL · AROUND THE WORLD</div>
          <div className="w-56 border-t-2 border-navy-300 pt-1 text-sm text-navy-600">{t('event_coordinator')}</div>
        </div>
      </div>
    </div>
  );
});

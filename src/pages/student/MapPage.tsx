import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { usePassport } from '../../lib/hooks';
import { errorText } from '../../lib/api';
import type { PassportStation } from '../../lib/types';
import { WorldMap } from '../../components/WorldMap';
import { Legend } from '../../components/PassportBook';
import { PassportStamp } from '../../components/PassportStamp';
import { Flag } from '../../components/Brand';
import { Card, ErrorBox, Modal, PageLoader, cx } from '../../components/ui';

export default function MapPage() {
  const { t, tr, lang } = useI18n();
  const { data: p, loading, error } = usePassport();
  const [sel, setSel] = useState<PassportStation | null>(null);
  if (loading) return <PageLoader />;
  if (error || !p) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  const statuses = Object.fromEntries(p.stations.map((s) => [s.country.iso_numeric, s.status]));
  const route = [...p.stamps].sort((a, b) => a.awarded_at.localeCompare(b.awarded_at)).map((s) => s.country.iso_numeric);
  const ctr = sel ? (sel.country.tr[lang] ?? sel.country.tr.en) : null;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('travel_map')}</h1>
      <Card className="overflow-hidden p-2">
        <WorldMap statuses={statuses} route={route} pulse={p.stations.filter((s) => s.status === 'in_progress').map((s) => s.country.iso_numeric)}
          onSelect={(id) => setSel(p.stations.find((s) => s.country.iso_numeric === id) ?? null)} ariaLabel={t('travel_map')} />
        <div className="py-2"><Legend /></div>
      </Card>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {p.stations.map((s) => (
          <button key={s.station_id} onClick={() => setSel(s)} className={cx('card flex items-center gap-2 p-3 text-start transition hover:shadow-md',
            s.status === 'completed' && 'ring-2 ring-green-400', s.status === 'in_progress' && 'ring-2 ring-yellow-300')}>
            <Flag iso2={s.country.iso2} className="h-6 w-8" /><span className="truncate text-sm font-semibold">{s.country.tr[lang]?.name ?? s.country.tr.en?.name}</span>
          </button>
        ))}
      </div>
      <Modal open={!!sel} onClose={() => setSel(null)} title={ctr?.name ?? ''}>
        {sel && ctr && (
          <div className="space-y-3">
            <div className="flex items-center gap-3"><Flag iso2={sel.country.iso2} className="h-12 w-16" /><span className="text-4xl" aria-hidden>{sel.country.stamp_motif}</span></div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-slate-500">{t('capital')}</dt><dd className="font-semibold">{ctr.capital}</dd>
              <dt className="text-slate-500">{t('continent')}</dt><dd className="font-semibold">{t(`continent_${sel.country.continent}` as never)}</dd>
              <dt className="text-slate-500">{t('activity_status')}</dt>
              <dd className="font-semibold">{sel.status === 'completed' ? `✅ ${t('legend_completed')}` : sel.status === 'in_progress' ? `🟡 ${t('legend_in_progress')}` : `⚪ ${t('legend_not_visited')}`}</dd>
              {tr(sel.location_hint) && <><dt className="text-slate-500">{t('location')}</dt><dd className="font-semibold">{tr(sel.location_hint)}</dd></>}
            </dl>
            {ctr.intro && <p className="text-sm text-navy-800">{ctr.intro}</p>}
            {ctr.facts?.length > 0 && <div className="rounded-xl bg-gold-50 p-3 text-sm"><b>💡 {t('facts')}</b><ul className="mt-1 list-inside list-disc">{ctr.facts.map((f) => <li key={f}>{f}</li>)}</ul></div>}
            {sel.stamp && <div className="flex flex-col items-center gap-2"><div className="text-sm font-semibold text-green-700">{t('stamp_earned')}</div><div className="passport-page flex h-56 w-56 items-center justify-center rounded-3xl"><PassportStamp stamp={sel.stamp} size={180} /></div></div>}
          </div>
        )}
      </Modal>
    </div>
  );
}

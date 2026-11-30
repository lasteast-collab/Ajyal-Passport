import { useI18n } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { exportXlsx } from '../../lib/export';
import { Flag } from '../../components/Brand';
import { PageHeader } from '../../components/Shell';
import { Card, EmptyState, ErrorBox, PageLoader, ProgressBar } from '../../components/ui';
import { errorText } from '../../lib/api';
import { EventPicker, useSelectedEvent } from './common';
import { useAnalytics } from './Dashboard';

export default function Reports() {
  const { t, lang, tr } = useI18n();
  const { profile } = useAuth();
  const { events, eventId, setEventId, event } = useSelectedEvent();
  const { data: a, loading, error } = useAnalytics(eventId, null);
  if (!events.length) return <PageLoader />;
  const name = (c: { tr: Record<string, { name: string }> }) => c.tr[lang]?.name ?? c.tr.en?.name;
  const sorted = [...(a?.countries ?? [])].sort((x, y) => y.completions - x.completions);
  async function exportAll() {
    if (!a) return;
    await exportXlsx({
      Summary: [{ event: tr(event?.name), ...a.totals }],
      Countries: a.countries.map((c) => ({ country: name(c.country as never), visits: c.visits, completions: c.completions, attempts: c.attempts, avg_score: c.avg_score, completion_rate: c.visits ? Math.round((c.completions / c.visits) * 100) : 0 })),
      Classes: a.classes.map((c) => ({ class: c.name, students: c.students, stamps: c.stamps, avg_completion: c.avg_completion })),
      Achievements: a.achievements.map((x) => ({ achievement: tr(x.name), tier: x.tier, students: x.count })),
      Students: a.students.map((s) => ({ first_name: s.first_name, last_name: s.last_name, username: s.username, class: s.classes, stamps: s.stamps, points: s.points, avg_score: s.avg_score })),
    }, `ajyal-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_reports')} actions={<><EventPicker events={events} value={eventId} onChange={setEventId} />
        {(profile?.role === 'admin' || a) && <button className="btn-turq btn-sm" onClick={exportAll} disabled={!a}>⬇️ {t('export_xlsx')}</button>}</>} />
      {error ? <ErrorBox>{errorText(error, t)}</ErrorBox> : loading || !a ? <PageLoader /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <h2 className="mb-3 font-semibold">{t('most_visited')} / {t('least_visited')}</h2>
            <table className="table-base"><thead><tr><th>{t('country')}</th><th>{t('visits')}</th><th>{t('completions')}</th><th>{t('avg_score')}</th><th>{t('completion_rate')}</th></tr></thead>
              <tbody>{sorted.map((c) => {
                const rate = c.visits ? Math.round((c.completions / c.visits) * 100) : 0;
                return (<tr key={c.station_id}><td><span className="flex items-center gap-2"><Flag iso2={c.country.iso2} className="h-4 w-6" />{name(c.country as never)}</span></td>
                  <td>{c.visits}</td><td>{c.completions}</td><td>{c.avg_score ?? '—'}%</td><td className="w-32"><div className="flex items-center gap-2"><ProgressBar value={rate} className="h-2" /><span className="text-xs">{rate}%</span></div></td></tr>);
              })}</tbody></table>
            {!sorted.length && <EmptyState>{t('no_data')}</EmptyState>}
          </Card>
          <Card className="p-4">
            <h2 className="mb-3 font-semibold">{t('achievement_distribution')}</h2>
            <div className="space-y-2">{a.achievements.map((x) => (
              <div key={x.id} className="flex items-center gap-3"><span className="text-xl" aria-hidden>{x.icon}</span><span className="w-40 truncate text-sm">{tr(x.name)}</span>
                <ProgressBar value={a.totals.participating ? (x.count / a.totals.participating) * 100 : 0} className="h-2" color="bg-gold-400" /><span className="w-8 text-end text-sm font-semibold">{x.count}</span></div>))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

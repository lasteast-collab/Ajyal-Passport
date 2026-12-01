import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useI18n } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/hooks';
import { rpc, errorText } from '../../lib/api';
import { backend } from '../../lib/backend';
import { exportCsv, exportXlsx } from '../../lib/export';
import type { Country } from '../../lib/types';
import type { Translatable } from '../../lib/i18n';
import { Flag } from '../../components/Brand';
import { PageHeader } from '../../components/Shell';
import { Card, EmptyState, ErrorBox, Input, PageLoader, ProgressBar, Select, StatCard } from '../../components/ui';
import { EventPicker, useSelectedEvent } from './common';

export type Analytics = {
  scope: string;
  totals: { students: number; participating: number; teachers: number | null; classes: number; events: number; countries: number; stations: number; stamps: number; avg_score: number | null; avg_completion: number | null };
  countries: { station_id: string; country: Country; visits: number; completions: number; attempts: number; avg_score: number | null }[];
  classes: { id: string; name: string; students: number; stamps: number; avg_completion: number }[];
  achievements: { id: string; name: Translatable; icon: string; tier: string; count: number }[];
  students: { id: string; first_name: string; last_name: string; username: string; passport_number: string; is_active: boolean; classes: string | null; stamps: number; points: number; avg_score: number | null; last_activity: string | null; stations: Record<string, string> }[];
  score_distribution: { bucket: number; count: number }[];
};

export function useAnalytics(eventId: string | null, classId: string | null) {
  return useAsync(() => (eventId ? rpc<Analytics>('analytics', { p_event_id: eventId, p_class_id: classId }) : Promise.resolve(null)), [eventId, classId]);
}

export default function Dashboard() {
  const { t, lang, fmtDate } = useI18n();
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const base = isAdmin ? '/a' : '/t';
  const { events, eventId, setEventId, loading: evLoading } = useSelectedEvent();
  const [classId, setClassId] = useState<string | null>(null);
  const [countryFilter, setCountryFilter] = useState('');
  const [search, setSearch] = useState('');
  const { data: a, loading, error } = useAnalytics(eventId, classId);
  const settings = useAsync(async () => eventId ? (await backend.from('event_settings').select('teacher_export_allowed').eq('event_id', eventId).maybeSingle()).data : null, [eventId]);
  const canExport = isAdmin || !!settings.data?.teacher_export_allowed;

  const countryName = (c: Country) => c.tr[lang]?.name ?? c.tr.en?.name ?? c.iso2;
  const students = useMemo(() => (a?.students ?? []).filter((s) => {
    const q = search.trim().toLowerCase();
    if (q && !`${s.first_name} ${s.last_name} ${s.username} ${s.passport_number}`.toLowerCase().includes(q)) return false;
    if (countryFilter && !s.stations[countryFilter]) return false;
    return true;
  }), [a, search, countryFilter]);

  if (evLoading) return <PageLoader />;
  if (!events.length) return <EmptyState>{t('no_data')}</EmptyState>;

  const popularity = (a?.countries ?? []).map((c) => ({ name: countryName(c.country), visits: c.visits, completions: c.completions, color: c.country.stamp_color }));
  const dist = [0, 1, 2, 3, 4].map((b) => ({ name: `${b * 20}–${b === 4 ? 100 : b * 20 + 19}%`, count: a?.score_distribution.find((d) => d.bucket === b)?.count ?? 0 }));

  function exportRows() {
    return students.map((s) => ({
      first_name: s.first_name, last_name: s.last_name, username: s.username, passport: s.passport_number, class: s.classes ?? '',
      stamps: s.stamps, points: s.points, avg_score: s.avg_score ?? '', last_activity: s.last_activity ?? '',
      ...Object.fromEntries((a?.countries ?? []).map((c) => [countryName(c.country), s.stations[c.station_id] ?? 'not_visited'])),
    }));
  }

  return (
    <div className="space-y-5">
      <PageHeader title={isAdmin ? t('admin_dashboard') : t('teacher_dashboard')}
        actions={<>
          <EventPicker events={events} value={eventId} onChange={setEventId} />
          <Link to={`/live/${eventId ?? ''}`} className="btn-gold btn-sm">📺 {t('nav_live')}</Link>
          <Link to={eventId ? `/live/board/${eventId}` : '/live/board'} className="btn-sm btn border border-[#ffd23f] bg-[#111418] text-[#ffd23f] hover:bg-black">🛫 {t('nav_board')}</Link>
        </>} />
      {error ? <ErrorBox>{errorText(error, t)}</ErrorBox> : null}
      {loading || !a ? <PageLoader /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard icon="🎒" label={t('total_students')} value={a.totals.students} />
            <StatCard icon="🧭" label={t('participating')} value={a.totals.participating} accent="text-turq-700" />
            <StatCard icon="🛂" label={t('stamps_awarded')} value={a.totals.stamps} accent="text-gold-700" />
            <StatCard icon="📈" label={t('avg_completion')} value={`${a.totals.avg_completion ?? 0}%`} />
            {isAdmin && <>
              <StatCard icon="🧑‍🏫" label={t('total_teachers')} value={a.totals.teachers ?? 0} />
              <StatCard icon="🏫" label={t('total_classes')} value={a.totals.classes} />
              <StatCard icon="🌍" label={t('total_countries')} value={`${a.totals.stations} / ${a.totals.countries}`} />
              <StatCard icon="🎯" label={t('avg_score')} value={`${a.totals.avg_score ?? 0}%`} />
            </>}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h2 className="mb-3 font-semibold">{t('country_popularity')}</h2>
              <div className="h-64" dir="ltr">
                <ResponsiveContainer>
                  <BarChart data={popularity}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} tick={{ fontSize: 12 }} /><Tooltip />
                    <Bar dataKey="visits" name={t('visits')} fill="#cbd5e1" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="completions" name={t('completions')} radius={[6, 6, 0, 0]}>{popularity.map((p, i) => <Cell key={i} fill={p.color} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="p-4">
              <h2 className="mb-3 font-semibold">{t('score_distribution')}</h2>
              <div className="h-64" dir="ltr">
                <ResponsiveContainer>
                  <BarChart data={dist}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} tick={{ fontSize: 12 }} /><Tooltip />
                    <Bar dataKey="count" fill="#14b0a0" radius={[6, 6, 0, 0]} /></BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-4 lg:col-span-1">
              <h2 className="mb-3 font-semibold">{t('classes')}</h2>
              <div className="space-y-3">{a.classes.map((c) => (
                <div key={c.id}><div className="mb-1 flex justify-between text-sm"><span className="font-medium">{c.name} <span className="text-slate-400">({c.students})</span></span><span>{c.avg_completion}%</span></div><ProgressBar value={c.avg_completion} /></div>
              ))}{!a.classes.length && <p className="text-sm text-slate-500">{t('no_data')}</p>}</div>
            </Card>
            <Card className="p-4 lg:col-span-2">
              <h2 className="mb-3 font-semibold">{t('achievement_distribution')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{a.achievements.map((x) => (
                <div key={x.id} className="flex items-center gap-2 rounded-xl bg-navy-50 p-2"><span className="text-2xl" aria-hidden>{x.icon}</span><div className="min-w-0"><div className="truncate text-xs">{(x.name as Record<string, string>)[lang] ?? (x.name as Record<string, string>).en}</div><div className="font-bold">{x.count}</div></div></div>
              ))}</div>
            </Card>
          </div>

          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{t('student_progress')} <span className="text-slate-400">({students.length})</span></h2>
              <div className="flex flex-wrap gap-2">
                <Input placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} className="!min-h-[38px] w-44 !py-1.5" />
                <Select value={classId ?? ''} onChange={(e) => setClassId(e.target.value || null)} className="!min-h-[38px] w-auto !py-1.5" aria-label={t('filter_class')}>
                  <option value="">{t('filter_class')}: {t('all')}</option>{a.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} className="!min-h-[38px] w-auto !py-1.5" aria-label={t('filter_country')}>
                  <option value="">{t('filter_country')}: {t('all')}</option>{a.countries.map((c) => <option key={c.station_id} value={c.station_id}>{countryName(c.country)}</option>)}
                </Select>
                {canExport ? <>
                  <button className="btn-outline btn-sm" onClick={() => exportCsv(exportRows(), 'ajyal-students.csv')}>{t('export_csv')}</button>
                  <button className="btn-outline btn-sm" onClick={() => void exportXlsx({ Students: exportRows() }, 'ajyal-students.xlsx')}>{t('export_xlsx')}</button>
                </> : <span className="text-xs text-slate-400">{t('export_not_allowed')}</span>}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead><tr><th>{t('name')}</th><th>{t('class')}</th>
                  {a.countries.map((c) => <th key={c.station_id} className="text-center"><Flag iso2={c.country.iso2} className="h-4 w-6" title={countryName(c.country)} /></th>)}
                  <th>{t('stamps')}</th><th>{t('points')}</th><th>{t('avg_score')}</th><th>{t('last_activity')}</th><th /></tr></thead>
                <tbody>{students.map((s) => (
                  <tr key={s.id} className={s.is_active ? '' : 'opacity-50'}>
                    <td className="font-medium">{s.first_name} {s.last_name}<div className="font-mono text-[11px] text-slate-400">{s.username}</div></td>
                    <td>{s.classes}</td>
                    {a.countries.map((c) => <td key={c.station_id} className="text-center" aria-label={s.stations[c.station_id] ?? 'not_visited'}>{s.stations[c.station_id] === 'completed' ? '✅' : s.stations[c.station_id] === 'in_progress' ? '🟡' : '·'}</td>)}
                    <td className="font-semibold">{s.stamps}</td><td>{s.points}</td><td>{s.avg_score != null ? `${s.avg_score}%` : '—'}</td>
                    <td className="whitespace-nowrap text-xs text-slate-500">{s.last_activity ? fmtDate(s.last_activity, true) : '—'}</td>
                    <td><Link className="btn-outline btn-sm" to={`${base}/students/${s.id}?event=${eventId}`}>{t('view')}</Link></td>
                  </tr>))}
                </tbody>
              </table>
              {!students.length && <EmptyState>{t('no_data')}</EmptyState>}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

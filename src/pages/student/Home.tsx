import { Link } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { usePassport } from '../../lib/hooks';
import { errorText } from '../../lib/api';
import { Flag } from '../../components/Brand';
import { WorldMap } from '../../components/WorldMap';
import { PassportStamp } from '../../components/PassportStamp';
import { AchievementBadge } from '../../components/Achievement';
import { Card, EmptyState, ErrorBox, InfoBox, PageLoader, ProgressBar, StatCard, cx } from '../../components/ui';
import { Avatar, AvatarPicker } from '../../components/AvatarPicker';
import { useState } from 'react';

export default function StudentHome() {
  const { t, tr, lang } = useI18n();
  const { profile } = useAuth();
  const { data: p, loading, error, reload } = usePassport();
  const [picker, setPicker] = useState(false);
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  if (!p?.event) return <Card className="p-6"><EmptyState icon="🧳">{t('no_event')}</EmptyState></Card>;

  const statuses = Object.fromEntries(p.stations.map((s) => [s.country.iso_numeric, s.status]));
  const next = p.stations.filter((s) => s.status !== 'completed');
  const latest = [...p.stamps].sort((a, b) => b.awarded_at.localeCompare(a.awarded_at))[0];
  const earnedBadges = p.achievements.filter((a) => a.earned_at);
  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy-800 via-navy-900 to-navy-950 p-5 text-white shadow-passport">
        <div className="guilloche absolute inset-0 opacity-30" />
        <div className="relative space-y-3">
          <div className="text-sm text-turq-200">{tr(p.event.name)}</div>
          <div className="flex items-center gap-3">
            <button onClick={() => setPicker(true)} className="group relative shrink-0" aria-label={t('choose_avatar')}>
              <Avatar url={profile?.avatar_url} emoji={profile?.avatar_emoji} className="h-16 w-16 ring-gold-400" />
              <span className="absolute -bottom-1 -end-1 flex h-6 w-6 items-center justify-center rounded-full bg-gold-400 text-xs text-navy-950 shadow group-hover:scale-110" aria-hidden>✎</span>
            </button>
            <div>
              <h1 className="text-2xl font-bold">{t('hello', { name: profile?.nickname || profile?.first_name || '' })} 👋</h1>
              <p className="text-navy-100">{profile?.avatar_url ? t('ready_to_explore') : <button className="font-semibold text-gold-300 underline-offset-4 hover:underline" onClick={() => setPicker(true)}>🪪 {t('avatar_prompt')}</button>}</p>
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-sm"><span>{t('countries_completed', { done: p.totals.required_done, total: p.totals.required })}</span><b>{p.totals.completion_pct}%</b></div>
            <ProgressBar value={p.totals.completion_pct} className="bg-white/15" color="bg-gradient-to-r from-turq-400 to-gold-400" />
          </div>
          {p.event.is_open ? (
            <Link to="/s/scan" className="btn-gold w-full py-4 text-lg font-bold tracking-wide">📷 {t('scan_qr')}</Link>
          ) : <InfoBox tone="warn">{t('event_closed_banner')}</InfoBox>}
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3">
        <StatCard icon="🛂" label={t('stamps')} value={p.totals.stamps} accent="text-turq-700" />
        <StatCard icon="⭐" label={t('total_points')} value={p.totals.points} accent="text-gold-700" />
        <StatCard icon="🏅" label={t('badges')} value={earnedBadges.length} />
      </div>

      <Link to="/s/map" className="block"><Card className="overflow-hidden p-2 transition hover:shadow-md"><WorldMap statuses={statuses} route={[...p.stamps].sort((a, b) => a.awarded_at.localeCompare(b.awarded_at)).map((s) => s.country.iso_numeric)} ariaLabel={t('travel_map')} /></Card></Link>

      {next.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold text-navy-900">{t('next_destination')}</h2>
          <div className="space-y-2">
            {next.map((s) => (
              <Card key={s.station_id} className="flex items-center gap-3 p-3">
                <Flag iso2={s.country.iso2} className="h-8 w-11" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{s.country.tr[lang]?.name ?? s.country.tr.en?.name} {s.is_bonus && <span className="chip bg-gold-100 text-gold-800">{t('bonus')}</span>}</div>
                  {tr(s.location_hint) && <div className="truncate text-xs text-slate-500">📍 {tr(s.location_hint)}</div>}
                </div>
                <span className={cx('chip', s.status === 'in_progress' ? 'bg-yellow-100 text-yellow-800' : 'bg-slate-100 text-slate-600')}>
                  {s.status === 'in_progress' ? t('legend_in_progress') : t('legend_not_visited')}
                </span>
              </Card>
            ))}
          </div>
        </section>
      )}

      {latest && (
        <Link to="/s/passport?page=stamps" className="block">
          <Card className="flex items-center gap-4 p-4 transition hover:shadow-md">
            <div className="passport-page flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl"><PassportStamp stamp={latest} size={100} /></div>
            <div><div className="text-xs text-slate-500">{t('stamp_collection')}</div><div className="font-bold">{latest.country.tr[lang]?.name ?? latest.country.tr.en?.name}</div><div className="text-sm text-turq-700">{t('open_passport')} →</div></div>
          </Card>
        </Link>
      )}

      {earnedBadges.length > 0 && (
        <Link to="/s/achievements" className="block"><Card className="flex gap-3 overflow-x-auto p-4">{earnedBadges.map((a) => <AchievementBadge key={a.id} a={a} size="sm" />)}</Card></Link>
      )}

      <AvatarPicker open={picker} onClose={() => setPicker(false)} onSaved={() => void reload()} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Link to="/s/certificate" className="btn-outline">🎓 {t('nav_certificate')}</Link>
        <Link to="/s/history" className="btn-outline">🗂 {t('nav_history')}</Link>
        {p.event.leaderboard_enabled && <Link to="/s/leaderboard" className="btn-outline">🏆 {t('nav_leaderboard')}</Link>}
        <Link to="/s/passport" className="btn-outline">🛂 {t('nav_passport')}</Link>
      </div>
    </div>
  );
}

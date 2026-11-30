import { useI18n } from '../../lib/i18n';
import { useAsync, usePassport } from '../../lib/hooks';
import { rpc, errorText } from '../../lib/api';
import { Card, ErrorBox, InfoBox, PageLoader, cx } from '../../components/ui';

type LB = { individuals: { rank: number; name: string; stamps: number; points: number; is_me: boolean }[]; me: null | { rank: number; stamps: number; points: number };
  teams: { id: string; name: string; emoji: string; color: string; members: number; avg_stamps: number }[]; classes: { id: string; name: string; members: number; avg_stamps: number }[] };

export default function Leaderboard() {
  const { t } = useI18n();
  const pp = usePassport();
  const ev = pp.data?.event?.id;
  const { data, loading, error } = useAsync(() => (ev ? rpc<LB>('leaderboard', { p_event_id: ev }) : Promise.resolve(null)), [ev]);
  if (pp.loading || loading) return <PageLoader />;
  if (error || pp.error) return <ErrorBox>{errorText(error ?? pp.error, t)}</ErrorBox>;
  if (!data) return null;
  const medal = (r: number) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : `#${r}`);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('leaderboard_title')}</h1>
      <InfoBox>💙 {t('leaderboard_note')}</InfoBox>
      {data.teams.length > 0 && (
        <Card className="p-4"><h2 className="mb-3 font-bold">{t('teams')}</h2>
          <div className="space-y-2">{data.teams.map((tm) => (
            <div key={tm.id} className="flex items-center gap-3 rounded-xl p-2" style={{ background: `${tm.color}18` }}>
              <span className="text-2xl" aria-hidden>{tm.emoji}</span><span className="flex-1 font-semibold">{tm.name}</span>
              <span className="text-sm">{tm.avg_stamps} <span className="text-xs text-slate-500">{t('avg_stamps')}</span></span>
            </div>))}
          </div>
        </Card>
      )}
      <Card className="p-4"><h2 className="mb-3 font-bold">{t('classes')}</h2>
        <div className="space-y-2">{data.classes.map((c) => (
          <div key={c.id} className="flex items-center justify-between rounded-xl bg-navy-50 p-2.5"><span className="font-semibold">{c.name}</span><span className="text-sm">{c.avg_stamps} <span className="text-xs text-slate-500">{t('avg_stamps')}</span></span></div>))}
        </div>
      </Card>
      <Card className="p-4"><h2 className="mb-3 font-bold">{t('individuals')}</h2>
        <ol className="space-y-1.5">{data.individuals.map((r, i) => (
          <li key={i} className={cx('flex items-center gap-3 rounded-xl p-2', r.is_me ? 'bg-turq-50 ring-2 ring-turq-300' : 'bg-white')}>
            <span className="w-10 text-center text-lg">{medal(r.rank)}</span><span className="flex-1 font-medium">{r.name}</span>
            <span className="text-sm">🛂 {r.stamps}</span><span className="w-16 text-end text-sm text-gold-700">⭐ {r.points}</span>
          </li>))}
        </ol>
        {data.me && data.me.rank > 10 && <div className="mt-3 rounded-xl bg-turq-50 p-2 text-sm">{t('your_rank')}: #{data.me.rank} · 🛂 {data.me.stamps}</div>}
      </Card>
    </div>
  );
}

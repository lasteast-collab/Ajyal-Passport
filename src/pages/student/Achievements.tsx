import { useI18n } from '../../lib/i18n';
import { usePassport } from '../../lib/hooks';
import { errorText } from '../../lib/api';
import { AchievementBadge } from '../../components/Achievement';
import { Card, ErrorBox, PageLoader } from '../../components/ui';

export default function Achievements() {
  const { t, tr } = useI18n();
  const { data: p, loading, error } = usePassport();
  if (loading) return <PageLoader />;
  if (error || !p) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  const tiers = ['special', 'gold', 'silver', 'bronze'] as const;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('achievements_title')}</h1>
      {tiers.map((tier) => {
        const list = p.achievements.filter((a) => a.tier === tier);
        if (!list.length) return null;
        return (
          <Card key={tier} className="p-4">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-navy-500">{t(`tier_${tier}`)}</h2>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
              {list.map((a) => (
                <div key={a.id} className="flex flex-col items-center gap-1">
                  <AchievementBadge a={a} />
                  <p className="text-center text-xs text-slate-500">{tr(a.description)}</p>
                </div>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

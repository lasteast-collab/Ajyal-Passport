import type { Achievement } from '../lib/types';
import { useI18n } from '../lib/i18n';
import { cx } from './ui';

const TIER: Record<Achievement['tier'], { ring: string; bg: string; text: string }> = {
  bronze: { ring: 'from-amber-700 via-orange-300 to-amber-800', bg: 'bg-amber-50', text: 'text-amber-800' },
  silver: { ring: 'from-slate-500 via-slate-100 to-slate-500', bg: 'bg-slate-50', text: 'text-slate-700' },
  gold: { ring: 'from-gold-600 via-gold-200 to-gold-600', bg: 'bg-gold-50', text: 'text-gold-800' },
  special: { ring: 'from-turq-600 via-turq-200 to-navy-600', bg: 'bg-turq-50', text: 'text-turq-800' },
};

export function AchievementBadge({ a, size = 'md', animate, dark, preview }: { a: Achievement; size?: 'sm' | 'md' | 'lg'; animate?: boolean; dark?: boolean; preview?: boolean }) {
  const { tr, t, fmtDate } = useI18n();
  const earned = !!a.earned_at || animate || preview;
  const tier = TIER[a.tier];
  const dim = size === 'lg' ? 'h-28 w-28 text-5xl' : size === 'sm' ? 'h-12 w-12 text-xl' : 'h-20 w-20 text-4xl';
  return (
    <div className={cx('flex flex-col items-center gap-1.5 text-center', animate && 'anim-pop')}>
      <div className={cx('rounded-full bg-gradient-to-br p-[3px] shadow-md', earned ? tier.ring : 'from-slate-200 to-slate-300')}>
        <div className={cx('flex items-center justify-center rounded-full', dim, earned ? tier.bg : 'bg-slate-100 grayscale')} aria-hidden>
          <span className={cx(!earned && 'opacity-30')}>{earned ? a.icon : '🔒'}</span>
        </div>
      </div>
      {size !== 'sm' && (
        <div>
          <div className={cx('text-sm font-semibold', dark ? 'text-white' : earned ? 'text-navy-900' : 'text-slate-400')}>{tr(a.name)}</div>
          <div className={cx('text-[11px] font-medium uppercase tracking-wide', dark ? 'text-gold-200' : earned ? tier.text : 'text-slate-400')}>
            {t(`tier_${a.tier}` as never)}{a.points_bonus ? ` · +${a.points_bonus}` : ''}
          </div>
          {a.earned_at && <div className="text-[11px] text-slate-400">{t('earned_on', { date: fmtDate(a.earned_at) })}</div>}
        </div>
      )}
    </div>
  );
}

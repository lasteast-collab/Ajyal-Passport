import { useEffect } from 'react';
import type { AttemptResult } from '../lib/types';
import { useI18n } from '../lib/i18n';
import { usePrefs } from '../lib/prefs';
import { playStamp, playChime } from '../lib/sound';
import { PassportStamp } from './PassportStamp';
import { AchievementBadge } from './Achievement';
import { Flag } from './Brand';
import { Button, ProgressBar } from './ui';

/** Full-screen celebration shown only after the server confirms a new stamp. */
export function Celebration({ result, holder, onPassport, onScanNext }: { result: AttemptResult; holder: string; onPassport: () => void; onScanNext: () => void }) {
  const { t, lang } = useI18n();
  const { prefs } = usePrefs();
  const stamp = result.stamp!;
  const country = stamp.country.tr[lang]?.name ?? stamp.country.tr.en?.name ?? stamp.country.iso2;
  useEffect(() => {
    const timers: number[] = [];
    if (prefs.sound) timers.push(window.setTimeout(playStamp, 650));
    if (!prefs.reduceMotion) {
      import('canvas-confetti').then(({ default: confetti }) => {
        timers.push(window.setTimeout(() => {
          confetti({ particleCount: 140, spread: 80, origin: { y: 0.35 }, colors: ['#dcae2f', '#14b0a0', '#ffffff', '#2f4b9a'] });
          if (prefs.sound) playChime(true);
        }, 900));
      });
    }
    return () => timers.forEach(clearTimeout);
  }, [prefs.sound, prefs.reduceMotion]);
  const pct = result.progress.required ? Math.round((result.progress.stamps / result.progress.required) * 100) : 0;
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-gradient-to-b from-navy-950 via-navy-900 to-navy-800 text-white" role="dialog" aria-modal="true" aria-labelledby="cel-title">
      <div className="mx-auto flex min-h-full max-w-md flex-col items-center gap-5 px-5 py-10 text-center">
        <h1 id="cel-title" className="gold-foil anim-pop max-w-full break-words font-display text-[1.75rem] font-bold leading-tight tracking-wide sm:text-4xl">{t('congratulations')}</h1>
        <p className="text-lg text-turq-100">{t('visited_country', { country: lang === 'en' ? country.toUpperCase() : country })}</p>
        <Flag iso2={stamp.country.iso2} className="h-14 w-20 anim-pop" title={country} />
        <div className="passport-page anim-shake relative flex h-72 w-72 items-center justify-center rounded-3xl shadow-passport">
          <PassportStamp stamp={stamp} holder={holder} size={230} animate />
        </div>
        <div className="grid w-full grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/10 p-3"><div className="text-3xl font-bold text-gold-300">{result.score_pct}%</div><div className="text-xs text-navy-100">{t('final_score')}</div></div>
          <div className="rounded-2xl bg-white/10 p-3"><div className="text-3xl font-bold text-turq-300">+{stamp.points}</div><div className="text-xs text-navy-100">{t('points_earned')}</div></div>
        </div>
        <div className="w-full rounded-2xl bg-white/10 p-4 text-start">
          <div className="mb-2 flex justify-between text-sm"><span>{t('progress_update')}</span><span className="font-semibold">{t('countries_completed', { done: result.progress.stamps, total: result.progress.required })}</span></div>
          <ProgressBar value={pct} className="bg-white/20" color="bg-gradient-to-r from-turq-400 to-gold-400" />
        </div>
        {result.new_achievements.length > 0 && (
          <div className="w-full rounded-2xl border border-gold-400/40 bg-gold-400/10 p-4">
            <div className="mb-3 font-display tracking-widest text-gold-300">{t('new_achievement')}</div>
            <div className="flex flex-wrap justify-center gap-4">
              {result.new_achievements.map((a) => <AchievementBadge key={a.id} a={a} animate dark />)}
            </div>
          </div>
        )}
        <div className="flex w-full flex-col gap-2 pt-2">
          <Button variant="gold" className="w-full text-lg" onClick={onScanNext}>📷 {t('scan_next')}</Button>
          <Button variant="ghost" className="w-full !text-white hover:!bg-white/10" onClick={onPassport}>🛂 {t('back_to_passport')}</Button>
        </div>
      </div>
    </div>
  );
}

import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { isConfigured } from '../../lib/supabase';
import { AppMark, EventLogo, SchoolLogo } from '../../components/Brand';
import { AccessibilityButton, LanguageSwitcher, homeFor } from '../../components/Shell';
import { InfoBox } from '../../components/ui';

export default function Welcome() {
  const { t } = useI18n();
  const { profile } = useAuth();
  if (profile) return <Navigate to={homeFor(profile.role)} replace />;
  return (
    <div className="passport-cover relative min-h-screen overflow-hidden text-white">
      <div className="pointer-events-none absolute -end-32 -top-32 h-96 w-96 rounded-full bg-turq-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -start-20 h-96 w-96 rounded-full bg-gold-400/10 blur-3xl" />
      <header className="relative mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
        <div className="flex items-center gap-3"><SchoolLogo className="h-12 w-12" /><span className="text-sm text-navy-100">{t('school')} · {t('city')}</span></div>
        <div className="flex items-center gap-2"><LanguageSwitcher light /><AccessibilityButton light /></div>
      </header>
      <main className="relative mx-auto grid max-w-5xl items-center gap-10 px-5 pb-16 pt-6 md:grid-cols-2">
        <div className="anim-slide-up space-y-6">
          <div className="flex items-center gap-4"><AppMark size={84} className="anim-float" /><EventLogo className="h-24 w-24 rounded-full bg-white/95 p-1" /></div>
          <div>
            <p className="font-display text-sm tracking-[0.3em] text-gold-300">AJYAL HIGH SCHOOL PASSPORT</p>
            <h1 className="mt-2 text-4xl font-bold leading-tight md:text-5xl">{t('welcome_title')}</h1>
            <p className="mt-3 text-lg text-turq-100">{t('tagline')}</p>
            <p className="mt-4 max-w-md text-navy-100">{t('welcome_body')}</p>
          </div>
          {!isConfigured && <InfoBox tone="warn">Supabase is not configured. Copy <code>.env.example</code> to <code>.env</code> (see README).</InfoBox>}
          <div className="flex flex-wrap gap-3">
            <Link to="/login" className="btn-gold px-6 text-lg">🧳 {t('student_login')}</Link>
            <Link to="/login?staff=1" className="btn border border-white/30 text-white hover:bg-white/10">{t('staff_login')}</Link>
          </div>
          <Link to="/verify" className="inline-block text-sm text-turq-200 underline-offset-4 hover:underline">🔎 {t('verify_stamp')}</Link>
        </div>
        <div className="anim-pop">
          <div className="mx-auto max-w-sm rounded-[28px] border border-gold-400/40 bg-navy-900/60 p-6 shadow-passport backdrop-blur">
            <h2 className="mb-4 text-center font-display tracking-widest text-gold-300">{t('how_it_works')}</h2>
            <ol className="space-y-4">
              {([['📷', 'step_scan', 'scan_instructions'], ['🧠', 'step_learn', 'tagline'], ['🛂', 'step_stamp', 'welcome_body']] as const).map(([icon, title], i) => (
                <li key={title} className="flex items-center gap-4 rounded-2xl bg-white/5 p-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-turq-500/20 text-2xl" aria-hidden>{icon}</span>
                  <span><span className="me-2 font-display text-gold-300">{i + 1}.</span><span className="font-semibold">{t(title)}</span></span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </main>
    </div>
  );
}

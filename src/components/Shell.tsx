import { useState, type ReactNode } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { usePrefs } from '../lib/prefs';
import { LANGS } from '../lib/strings';
import { backend } from '../lib/backend';
import { useOnline, usePendingCount } from '../lib/offline';
import type { Role } from '../lib/types';
import { Wordmark } from './Brand';
import { Avatar } from './AvatarPicker';
import { Modal, PageLoader, Toggle, cx } from './ui';

export function LanguageSwitcher({ light }: { light?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const { profile } = useAuth();
  return (
    <div className={cx('flex rounded-xl p-0.5 text-xs font-semibold', light ? 'bg-white/10' : 'bg-navy-50')} role="group" aria-label={t('choose_language')}>
      {LANGS.map((l) => (
        <button key={l.code} lang={l.code} aria-pressed={lang === l.code}
          onClick={() => { setLang(l.code); if (profile) void backend.rpc('set_my_language', { p_lang: l.code }); }}
          className={cx('rounded-lg px-2.5 py-1.5 transition', lang === l.code ? (light ? 'bg-white text-navy-900' : 'bg-white text-navy-900 shadow-sm') : (light ? 'text-white/80' : 'text-navy-600'))}>
          {l.label}
        </button>
      ))}
    </div>
  );
}

export function AccessibilityButton({ light }: { light?: boolean }) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  const { prefs, setPref } = usePrefs();
  return (
    <>
      <button onClick={() => setOpen(true)} className={cx('btn-sm btn rounded-xl', light ? 'text-white hover:bg-white/10' : 'btn-ghost')} aria-label={t('accessibility')} title={t('accessibility')}>
        <span aria-hidden className="text-lg">♿</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('accessibility')}>
        <Toggle checked={prefs.largeText} onChange={(v) => setPref('largeText', v)} label={t('large_text')} />
        <Toggle checked={prefs.highContrast} onChange={(v) => setPref('highContrast', v)} label={t('high_contrast')} />
        <Toggle checked={prefs.reduceMotion} onChange={(v) => setPref('reduceMotion', v)} label={t('reduce_motion')} />
        <Toggle checked={prefs.sound} onChange={(v) => setPref('sound', v)} label={prefs.sound ? t('sound_on') : t('sound_off')} />
        <div className="mt-4"><LanguageSwitcher /></div>
      </Modal>
    </>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  const pending = usePendingCount();
  const { t } = useI18n();
  if (online && pending === 0) return null;
  return (
    <div role="status" className={cx('px-4 py-2 text-center text-sm font-medium', online ? 'bg-gold-100 text-gold-900' : 'bg-red-600 text-white')}>
      {online ? t('pending_submission') : t('offline')}
    </div>
  );
}

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { session, profile, loading } = useAuth();
  const loc = useLocation();
  if (loading || (session && !profile)) return <PageLoader />;
  if (!session || !profile) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!roles.includes(profile.role)) return <Navigate to={homeFor(profile.role)} replace />;
  return <>{children}</>;
}
export const homeFor = (r: Role) => (r === 'admin' ? '/a' : r === 'teacher' ? '/t' : '/s');

const studentNav = [
  { to: '/s', icon: '🏠', key: 'nav_home', end: true },
  { to: '/s/passport', icon: '🛂', key: 'nav_passport' },
  { to: '/s/scan', icon: '📷', key: 'nav_scan', primary: true },
  { to: '/s/map', icon: '🗺️', key: 'nav_map' },
  { to: '/s/achievements', icon: '🏅', key: 'nav_awards' },
] as const;

export function StudentShell() {
  const { t } = useI18n();
  const { signOut, profile } = useAuth();
  const nav = useNavigate();
  return (
    <RequireRole roles={['student']}>
      <div className="flex min-h-screen flex-col bg-gradient-to-b from-navy-50 to-white">
        <OfflineBanner />
        <header className="sticky top-0 z-30 bg-navy-900/95 text-white backdrop-blur no-print">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2.5">
            <NavLink to="/s" aria-label={t('nav_home')}><Wordmark light compact /></NavLink>
            <div className="flex items-center gap-1">
              <AccessibilityButton light />
              <button className="btn btn-sm text-white hover:bg-white/10" onClick={async () => { await signOut(); nav('/'); }} title={t('logout')} aria-label={t('logout')}>
                <Avatar url={profile?.avatar_url} emoji={profile?.avatar_emoji} className="h-8 w-8 text-sm ring-white/40" />
                <span className="hidden text-sm sm:inline">{profile?.first_name}</span><span aria-hidden>⎋</span>
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-28 pt-4"><Outlet /></main>
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-navy-100 bg-white/95 backdrop-blur no-print" aria-label="Main">
          <div className="mx-auto grid max-w-3xl grid-cols-5">
            {studentNav.map((n) => (
              <NavLink key={n.to} to={n.to} end={'end' in n ? n.end : false}
                className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-turq-600' : 'text-navy-500')}>
                {'primary' in n ? (
                  <span className="-mt-7 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-turq-400 to-turq-600 text-2xl text-white shadow-lg ring-4 ring-white" aria-hidden>{n.icon}</span>
                ) : <span className="text-xl" aria-hidden>{n.icon}</span>}
                <span>{t(n.key)}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </RequireRole>
  );
}

type NavItem = { to: string; icon: string; key: Parameters<ReturnType<typeof useI18n>['t']>[0]; end?: boolean };
const adminNav: NavItem[] = [
  { to: '/a', icon: '📊', key: 'nav_dashboard', end: true }, { to: '/a/events', icon: '🎪', key: 'nav_events' },
  { to: '/a/students', icon: '🎒', key: 'nav_students' }, { to: '/a/teachers', icon: '🧑‍🏫', key: 'nav_teachers' },
  { to: '/a/classes', icon: '🏫', key: 'nav_classes' }, { to: '/a/countries', icon: '🌍', key: 'nav_countries' },
  { to: '/a/stations', icon: '📍', key: 'nav_stations' }, { to: '/a/achievements', icon: '🏅', key: 'nav_achievements' },
  { to: '/a/teams', icon: '🤝', key: 'nav_teams' }, { to: '/a/reports', icon: '📑', key: 'nav_reports' },
  { to: '/a/settings', icon: '⚙️', key: 'nav_settings' }, { to: '/a/audit', icon: '🧾', key: 'nav_audit' },
  { to: '/a/flights', icon: '✈️', key: 'nav_flights' },
  { to: '/live', icon: '📺', key: 'nav_live' }, { to: '/live/board', icon: '🛫', key: 'nav_board' },
];
const teacherNav: NavItem[] = [
  { to: '/t', icon: '📊', key: 'nav_dashboard', end: true }, { to: '/t/reports', icon: '📑', key: 'nav_reports' }, { to: '/live', icon: '📺', key: 'nav_live' }, { to: '/live/board', icon: '🛫', key: 'nav_board' },
];

export function StaffShell({ role }: { role: 'admin' | 'teacher' }) {
  const { t } = useI18n();
  const { signOut, profile } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const items = role === 'admin' ? adminNav : teacherNav;
  const links = (
    <nav className="space-y-0.5" aria-label="Main">
      {items.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)}
          className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition', isActive ? 'bg-turq-500/15 text-turq-200' : 'text-navy-100 hover:bg-white/5')}>
          <span aria-hidden>{n.icon}</span>{t(n.key)}
        </NavLink>
      ))}
    </nav>
  );
  return (
    <RequireRole roles={role === 'admin' ? ['admin'] : ['teacher', 'admin']}>
      <div className="flex min-h-screen bg-slate-50">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 overflow-y-auto bg-navy-900 p-4 lg:flex no-print">
          <Wordmark light />{links}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <OfflineBanner />
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-navy-100 bg-white/95 px-4 py-2.5 backdrop-blur no-print">
            <button className="btn-ghost btn-sm lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">☰</button>
            <div className="hidden min-w-0 truncate text-sm font-semibold text-navy-800 sm:block">{role === 'admin' ? t('admin_dashboard') : t('teacher_dashboard')}</div>
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <LanguageSwitcher />
              <AccessibilityButton />
              <button className="btn-outline btn-sm shrink-0" onClick={async () => { await signOut(); nav('/'); }} aria-label={t('logout')}>
                <span aria-hidden className="sm:hidden">🚪</span><span className="hidden sm:inline">{profile?.first_name} · {t('logout')}</span></button>
            </div>
          </header>
          <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6"><Outlet /></main>
        </div>
        {open && (
          <div className="fixed inset-0 z-40 bg-navy-950/60 lg:hidden" onClick={() => setOpen(false)}>
            <aside className="h-full w-72 space-y-6 overflow-y-auto bg-navy-900 p-4" onClick={(e) => e.stopPropagation()}><Wordmark light />{links}</aside>
          </div>
        )}
      </div>
    </RequireRole>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-navy-900">{title}</h1>{subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

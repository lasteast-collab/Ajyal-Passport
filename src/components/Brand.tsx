import { useEffect, useState } from 'react';
import { supabase, isConfigured } from '../lib/supabase';
import { useI18n } from '../lib/i18n';
import { cx } from './ui';

/** Application mark: globe + travel route + passport stamp + AJYAL. */
export function AppMark({ size = 48, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label="Ajyal Passport">
      <defs>
        <radialGradient id="am-g" cx="40%" cy="35%" r="70%"><stop offset="0" stopColor="#62e3d1" /><stop offset=".55" stopColor="#14b0a0" /><stop offset="1" stopColor="#0f7069" /></radialGradient>
      </defs>
      <circle cx="100" cy="100" r="96" fill="#0a1636" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#dcae2f" strokeWidth="3" strokeDasharray="6 5" />
      <circle cx="100" cy="92" r="52" fill="url(#am-g)" />
      <g fill="none" stroke="#ecfdfa" strokeOpacity=".55" strokeWidth="2"><ellipse cx="100" cy="92" rx="22" ry="52" /><path d="M48 92h104M55 66h90M55 118h90" /></g>
      <path d="M60 64c-6 7 6 14 14 10s14-3 18 3-2 12 6 15 12-6 18-1" fill="none" stroke="#f9efc9" strokeWidth="5" strokeLinecap="round" opacity=".85" />
      <path d="M34 120 C 60 40, 140 30, 168 78" fill="none" stroke="#dcae2f" strokeWidth="3.5" strokeDasharray="7 6" strokeLinecap="round" className="anim-route" />
      <path d="M168 78 l-12 -2 l5 -5 z M168 78 l-3 -12 l-4 7 z" fill="#dcae2f" />
      <rect x="38" y="134" width="124" height="34" rx="6" fill="#dcae2f" />
      <text x="100" y="159" textAnchor="middle" fontFamily="Cinzel, Georgia, serif" fontWeight="700" fontSize="25" fill="#0a1636" letterSpacing="3">AJYAL</text>
    </svg>
  );
}

export function Wordmark({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2.5">
      <AppMark size={compact ? 36 : 44} />
      <div className="leading-tight">
        <div className={cx('keep-tracking font-display text-sm font-bold tracking-[0.18em]', light ? 'text-gold-300' : 'text-navy-900')}>AJYAL</div>
        <div className={cx('text-[11px] font-medium', light ? 'text-turq-200' : 'text-turq-700')}>{compact ? 'PASSPORT' : t('app_name')}</div>
      </div>
    </div>
  );
}

type Branding = { school_logo_url: string | null; event_logo_url: string | null; default_language: 'en' | 'ar' | 'he' };
let cache: Branding | null = null;
/** Official logos configured by the administrator (falls back to the bundled official assets). */
export function useBranding() {
  const [b, setB] = useState<Branding>(cache ?? { school_logo_url: '/brand/school-logo.jpg', event_logo_url: '/brand/event-logo.png', default_language: 'ar' });
  useEffect(() => {
    if (cache || !isConfigured) return;
    supabase.from('app_settings').select('school_logo_url, event_logo_url, default_language').eq('id', 1).maybeSingle().then(({ data }) => {
      if (data) {
        cache = { school_logo_url: data.school_logo_url || '/brand/school-logo.jpg', event_logo_url: data.event_logo_url || '/brand/event-logo.png', default_language: data.default_language };
        setB(cache);
      }
    });
  }, []);
  return b;
}
export function invalidateBranding() { cache = null; }

export function SchoolLogo({ className = 'h-14 w-14' }: { className?: string }) {
  const b = useBranding();
  const { t } = useI18n();
  return b.school_logo_url ? <img src={b.school_logo_url} alt={t('school')} className={cx('rounded-full bg-white object-contain', className)} crossOrigin="anonymous" /> : null;
}
export function EventLogo({ className = 'h-24 w-24' }: { className?: string }) {
  const b = useBranding();
  return b.event_logo_url ? <img src={b.event_logo_url} alt="Ajyal Around the World" className={cx('object-contain', className)} crossOrigin="anonymous" /> : null;
}

export function Flag({ iso2, className = 'h-5 w-7', title }: { iso2: string; className?: string; title?: string }) {
  return <img src={`/flags/${iso2.toLowerCase()}.svg`} alt={title ?? iso2} title={title} className={cx('inline-block rounded-[3px] object-cover shadow-sm ring-1 ring-black/10', className)} />;
}

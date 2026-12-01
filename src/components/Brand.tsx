import { useEffect, useState } from 'react';
import { backend, isConfigured } from '../lib/backend';
import { useI18n } from '../lib/i18n';
import { cx } from './ui';

/** The one official logo — "Ajyal Around the World" (public/brand/logo.png). Used everywhere a logo appears. */
export const LOGO_SRC = '/brand/logo.png';
export function AppMark({ size = 48, className = '' }: { size?: number; className?: string }) {
  return <img src={LOGO_SRC} width={size} height={size} alt="Ajyal Around the World" className={cx('inline-block shrink-0 object-contain', className)} style={{ width: size, height: size }} />;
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

type Branding = { default_language: 'en' | 'ar' | 'he' };
let cache: Branding | null = null;
/** Public settings shown before sign-in (default language). */
export function useBranding() {
  const [b, setB] = useState<Branding>(cache ?? { default_language: 'ar' });
  useEffect(() => {
    if (cache || !isConfigured) return;
    backend.from('app_settings').select('default_language').eq('id', 1).maybeSingle().then(({ data }) => {
      if (data) { cache = { default_language: data.default_language }; setB(cache); }
    });
  }, []);
  return b;
}
export function invalidateBranding() { cache = null; }

export function Flag({ iso2, className = 'h-5 w-7', title }: { iso2: string; className?: string; title?: string }) {
  return <img src={`/flags/${iso2.toLowerCase()}.svg`} alt={title ?? iso2} title={title} className={cx('inline-block rounded-[3px] object-cover shadow-sm ring-1 ring-black/10', className)} />;
}

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { usePassport } from '../../lib/hooks';
import { errorText } from '../../lib/api';
import { elementsToPdf } from '../../lib/export';
import { Certificate } from '../../components/Certificate';
import { Button, Card, EmptyState, ErrorBox, PageLoader } from '../../components/ui';

export default function CertificatePage() {
  const { t } = useI18n();
  const { data: p, loading, error } = usePassport();
  const ref = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const f = () => wrap.current && setScale(wrap.current.clientWidth / 1123);
    f(); window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, [p]);
  if (loading) return <PageLoader />;
  if (error || !p) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  if (!p.totals.certificate_eligible) {
    return <Card className="p-6"><EmptyState icon="🎓">{t('certificate_locked', { n: Math.max(1, p.event?.certificate_min_stamps ?? 1) })}</EmptyState></Card>;
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('nav_certificate')}</h1>
      <div ref={wrap} className="w-full overflow-hidden rounded-2xl shadow-passport" style={{ height: 794 * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: 1123 }} dir="ltr"><div dir={document.documentElement.dir}><Certificate ref={ref} p={p} /></div></div>
      </div>
      <Button variant="gold" className="w-full" loading={busy} onClick={async () => {
        setBusy(true);
        try { await elementsToPdf([ref.current!], `ajyal-certificate-${p.student.passport_number}.pdf`, 'landscape'); } finally { setBusy(false); }
      }}>⬇️ {t('certificate_download')}</Button>
    </div>
  );
}

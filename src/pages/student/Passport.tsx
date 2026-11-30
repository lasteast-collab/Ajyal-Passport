import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { usePassport } from '../../lib/hooks';
import { errorText } from '../../lib/api';
import { PassportBook } from '../../components/PassportBook';
import { Card, EmptyState, ErrorBox, InfoBox, PageLoader } from '../../components/ui';

export default function PassportPage({ studentId }: { studentId?: string }) {
  const { t, tr } = useI18n();
  const [params] = useSearchParams();
  const eventId = params.get('event');
  const page = params.get('page') as 'stamps' | 'map' | null;
  const { data: p, loading, error } = usePassport(eventId, studentId);
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  if (!p?.event) return <Card className="p-6"><EmptyState icon="🧳">{t('no_event')}</EmptyState></Card>;
  return (
    <div className="space-y-4">
      <div className="text-center"><h1 className="text-xl font-bold">{t('passport')}</h1><p className="text-sm text-slate-500">{tr(p.event.name)}</p></div>
      {!p.event.is_open && <InfoBox tone="warn">{t('event_closed_banner')}</InfoBox>}
      <PassportBook p={p} startAt={page ?? undefined} />
    </div>
  );
}

import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { usePassport } from '../../lib/hooks';
import { errorText } from '../../lib/api';
import { PassportBook } from '../../components/PassportBook';
import { AvatarPicker } from '../../components/AvatarPicker';
import { useState } from 'react';
import { Card, EmptyState, ErrorBox, InfoBox, PageLoader } from '../../components/ui';

export default function PassportPage({ studentId }: { studentId?: string }) {
  const { t, tr } = useI18n();
  const [params] = useSearchParams();
  const eventId = params.get('event');
  const page = params.get('page') as 'stamps' | 'map' | null;
  const { data: p, loading, error, reload } = usePassport(eventId, studentId);
  const [picker, setPicker] = useState(false);
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  if (!p?.event) return <Card className="p-6"><EmptyState icon="🧳">{t('no_event')}</EmptyState></Card>;
  return (
    <div className="space-y-4">
      <div className="text-center"><h1 className="text-xl font-bold">{t('passport')}</h1><p className="text-sm text-slate-500">{tr(p.event.name)}</p></div>
      {!p.event.is_open && <InfoBox tone="warn">{t('event_closed_banner')}</InfoBox>}
      {!studentId && <div className="flex justify-center"><button className="btn-outline btn-sm" onClick={() => setPicker(true)}>🪪 {t('change_avatar')}</button></div>}
      <PassportBook key={p.student.avatar_url ?? 'none'} p={p} startAt={page ?? undefined} />
      {!studentId && <AvatarPicker open={picker} onClose={() => setPicker(false)} onSaved={() => void reload()} />}
    </div>
  );
}

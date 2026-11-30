import { Link } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { useAsync } from '../../lib/hooks';
import { rpc, errorText } from '../../lib/api';
import type { Translatable } from '../../lib/i18n';
import { Card, EmptyState, ErrorBox, PageLoader, ProgressBar } from '../../components/ui';

type Ev = { id: string; name: Translatable; status: string; start_at: string; end_at: string; is_open: boolean; stamps: number; stations: number };

export default function History() {
  const { t, tr, fmtDate } = useI18n();
  const { data, loading, error } = useAsync(() => rpc<Ev[]>('my_events'));
  if (loading) return <PageLoader />;
  if (error) return <ErrorBox>{errorText(error, t)}</ErrorBox>;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('history_title')}</h1>
      {!data?.length && <EmptyState>{t('no_data')}</EmptyState>}
      {data?.map((e) => (
        <Card key={e.id} className="space-y-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div><div className="font-bold">{tr(e.name)}</div><div className="text-xs text-slate-500">{fmtDate(e.start_at)} – {fmtDate(e.end_at)}</div></div>
            <span className={e.is_open ? 'chip bg-turq-100 text-turq-800' : 'chip bg-slate-100 text-slate-600'}>{e.is_open ? t('current') : t('archived')}</span>
          </div>
          <ProgressBar value={e.stations ? (e.stamps / e.stations) * 100 : 0} />
          <div className="flex items-center justify-between text-sm"><span>🛂 {e.stamps} / {e.stations}</span><Link className="btn-outline btn-sm" to={`/s/passport?event=${e.id}`}>{t('view_passport')}</Link></div>
        </Card>
      ))}
    </div>
  );
}

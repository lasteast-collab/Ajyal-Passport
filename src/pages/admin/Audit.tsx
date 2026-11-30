import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import { PageHeader } from '../../components/Shell';
import { Card, PageLoader } from '../../components/ui';

type Log = { id: number; action: string; entity: string | null; entity_id: string | null; details: Record<string, unknown>; created_at: string; profiles: { username: string } | null };

export default function Audit() {
  const { t, fmtDate } = useI18n();
  const { data, loading } = useAsync(() => q<Log[]>(supabase.from('audit_logs').select('*, profiles(username)').order('created_at', { ascending: false }).limit(300) as never));
  if (loading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_audit')} />
      <Card className="overflow-x-auto p-2">
        <table className="table-base"><thead><tr><th>{t('date')}</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
          <tbody>{data?.map((l) => (
            <tr key={l.id}><td className="whitespace-nowrap text-xs">{fmtDate(l.created_at, true)}</td><td className="font-mono text-xs">{l.profiles?.username ?? '—'}</td>
              <td><span className="chip bg-navy-50 text-navy-700">{l.action}</span></td><td className="font-mono text-[11px] text-slate-500">{l.entity} {l.entity_id?.slice(0, 8)}</td>
              <td className="max-w-xs truncate font-mono text-[11px] text-slate-500">{JSON.stringify(l.details)}</td></tr>))}
          </tbody></table>
      </Card>
    </div>
  );
}

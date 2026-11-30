import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import { PageHeader } from '../../components/Shell';
import { Button, Card, ErrorBox, Input, PageLoader, Select } from '../../components/ui';
import { EventPicker, useSelectedEvent } from '../staff/common';

type Team = { id: string; name: string; color: string; emoji: string };
type Student = { id: string; first_name: string; last_name: string; class_members: { classes: { name: string } }[] };

export default function Teams() {
  const { t } = useI18n();
  const { events, eventId, setEventId } = useSelectedEvent();
  const teams = useAsync(() => eventId ? q<Team[]>(supabase.from('teams').select('id, name, color, emoji').eq('event_id', eventId).order('name') as never) : Promise.resolve([]), [eventId]);
  const members = useAsync(() => eventId ? q<{ team_id: string; profile_id: string }[]>(supabase.from('team_members').select('team_id, profile_id').eq('event_id', eventId) as never) : Promise.resolve([]), [eventId]);
  const students = useAsync(() => q<Student[]>(supabase.from('profiles').select('id, first_name, last_name, class_members(classes(name))').eq('role', 'student').eq('is_active', true).order('first_name') as never));
  const [nt, setNt] = useState({ name: '', emoji: '🌍', color: '#14b0a0' });
  const [err, setErr] = useState('');
  if (!events.length || teams.loading) return <PageLoader />;
  const teamOf = (pid: string) => members.data?.find((m) => m.profile_id === pid)?.team_id ?? '';
  async function assign(pid: string, teamId: string) {
    setErr('');
    try {
      await q(supabase.from('team_members').delete().eq('profile_id', pid).eq('event_id', eventId!) as never);
      if (teamId) await q(supabase.from('team_members').insert({ team_id: teamId, profile_id: pid, event_id: eventId }) as never);
      void members.reload();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_teams')} actions={<EventPicker events={events} value={eventId} onChange={setEventId} />} />
      <ErrorBox>{err}</ErrorBox>
      <Card className="flex flex-wrap items-end gap-2 p-4">
        <Input className="w-20 text-center" value={nt.emoji} onChange={(e) => setNt({ ...nt, emoji: e.target.value })} aria-label={t('icon')} />
        <Input className="w-48" placeholder={t('name')} value={nt.name} onChange={(e) => setNt({ ...nt, name: e.target.value })} />
        <Input type="color" className="h-11 w-16 p-1" value={nt.color} onChange={(e) => setNt({ ...nt, color: e.target.value })} aria-label="color" />
        <Button variant="turq" disabled={!nt.name} onClick={async () => { try { await q(supabase.from('teams').insert({ ...nt, event_id: eventId }) as never); setNt({ ...nt, name: '' }); void teams.reload(); } catch (e) { setErr((e as Error).message); } }}>＋ {t('add_team')}</Button>
        <div className="flex flex-wrap gap-2">{teams.data?.map((tm) => (
          <span key={tm.id} className="chip gap-2 px-3 py-1.5 text-sm" style={{ background: `${tm.color}22`, color: tm.color }}>{tm.emoji} {tm.name} ({members.data?.filter((m) => m.team_id === tm.id).length ?? 0})
            <button onClick={async () => { if (confirm(t('delete') + '?')) { await supabase.from('teams').delete().eq('id', tm.id); void teams.reload(); void members.reload(); } }} aria-label={t('delete')}>✕</button></span>))}
        </div>
      </Card>
      <Card className="overflow-x-auto p-2">
        <table className="table-base"><thead><tr><th>{t('name')}</th><th>{t('class')}</th><th>{t('team_members')}</th></tr></thead>
          <tbody>{students.data?.map((s) => (
            <tr key={s.id}><td>{s.first_name} {s.last_name}</td><td>{s.class_members.map((m) => m.classes.name).join(', ')}</td>
              <td><Select className="!min-h-[36px] !py-1 text-sm" value={teamOf(s.id)} onChange={(e) => assign(s.id, e.target.value)}>
                <option value="">{t('unassigned')}</option>{teams.data?.map((tm) => <option key={tm.id} value={tm.id}>{tm.emoji} {tm.name}</option>)}</Select></td></tr>))}
          </tbody></table>
      </Card>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useI18n, type Translatable } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { backend } from '../../lib/backend';
import { rpc, errorText } from '../../lib/api';
import { PageHeader } from '../../components/Shell';
import { Button, Card, ErrorBox, Field, InfoBox, Input, Modal, PageLoader, Select, Tabs, Toggle, TrInput, cx } from '../../components/ui';
import { useEvents, type EventRow } from '../staff/common';

type Settings = { event_id: string; feedback_mode: 'immediate' | 'end'; hints_enabled: boolean; enforce_order: boolean; leaderboard_enabled: boolean; team_mode_enabled: boolean;
  leaderboard_name_mode: 'nickname' | 'first_name' | 'hidden'; live_hide_names: boolean; teacher_export_allowed: boolean; certificate_min_stamps: number; completion_required_stamps: number | null };

const toLocal = (iso: string) => new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function Events() {
  const { t, tr, fmtDate } = useI18n();
  const { events, loading, reload } = useEvents();
  const [edit, setEdit] = useState<EventRow | 'new' | null>(null);
  if (loading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_events')} actions={<Button variant="turq" onClick={() => setEdit('new')}>＋ {t('new_event')}</Button>} />
      <div className="grid gap-3 md:grid-cols-2">
        {events.map((e) => (
          <Card key={e.id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div><div className="text-lg font-bold">{tr(e.name)} {e.is_default && <span className="chip bg-gold-100 text-gold-800">★</span>}</div><div className="text-xs text-slate-500">{fmtDate(e.start_at)} – {fmtDate(e.end_at)}</div></div>
              <span className={cx('chip', e.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')}>{t(`status_${e.status}` as never)}</span>
            </div>
            <p className="line-clamp-2 text-sm text-slate-600">{tr(e.description)}</p>
            <Button size="sm" variant="outline" onClick={() => setEdit(e)}>{t('edit')} · {t('event_settings')}</Button>
          </Card>
        ))}
      </div>
      {edit && <EventModal ev={edit === 'new' ? null : edit} onClose={() => { setEdit(null); void reload(); }} />}
    </div>
  );
}

function EventModal({ ev, onClose }: { ev: EventRow | null; onClose: () => void }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'details' | 'settings' | 'participants' | 'danger'>('details');
  const [name, setName] = useState<Translatable>(ev?.name ?? {});
  const [desc, setDesc] = useState<Translatable>(ev?.description ?? {});
  const [start, setStart] = useState(ev ? toLocal(ev.start_at) : toLocal(new Date().toISOString()));
  const [end, setEnd] = useState(ev ? toLocal(ev.end_at) : toLocal(new Date(Date.now() + 7 * 864e5).toISOString()));
  const [status, setStatus] = useState(ev?.status ?? 'draft');
  const [isDefault, setDefault] = useState(ev?.is_default ?? false);
  const [s, setS] = useState<Settings | null>(null);
  const classes = useAsync(() => q<{ id: string; name: string }[]>(backend.from('classes').select('id, name').order('name') as never));
  const teachers = useAsync(() => q<{ id: string; first_name: string; last_name: string }[]>(backend.from('profiles').select('id, first_name, last_name').eq('role', 'teacher') as never));
  const [partClasses, setPartClasses] = useState<Set<string>>(new Set());
  const [partTeachers, setPartTeachers] = useState<Set<string>>(new Set());
  const [confirmReset, setConfirmReset] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!ev) return;
    backend.from('event_settings').select('*').eq('event_id', ev.id).single().then(({ data }) => setS(data as Settings));
    backend.from('event_participants').select('class_id, teacher_id').eq('event_id', ev.id).then(({ data }: { data: { class_id: string | null; teacher_id: string | null }[] | null }) => {
      setPartClasses(new Set((data ?? []).filter((x) => x.class_id).map((x) => x.class_id!)));
      setPartTeachers(new Set((data ?? []).filter((x) => x.teacher_id).map((x) => x.teacher_id!)));
    });
  }, [ev]);

  async function save() {
    setBusy(true); setErr('');
    try {
      const row = { name, description: desc, start_at: new Date(start).toISOString(), end_at: new Date(end).toISOString(), status, is_default: isDefault };
      if (isDefault) await q(backend.from('events').update({ is_default: false }).neq('id', ev?.id ?? '00000000-0000-0000-0000-000000000000') as never);
      let id = ev?.id;
      if (id) await q(backend.from('events').update(row).eq('id', id) as never);
      else id = (await q<{ id: string }>(backend.from('events').insert(row).select('id').single() as never)).id;
      if (s && ev) { const { event_id: _e, ...rest } = s; void _e; await q(backend.from('event_settings').update(rest).eq('event_id', id) as never); }
      await q(backend.from('event_participants').delete().eq('event_id', id!) as never);
      const parts = [...[...partClasses].map((class_id) => ({ event_id: id, class_id })), ...[...partTeachers].map((teacher_id) => ({ event_id: id, teacher_id }))];
      if (parts.length) await q(backend.from('event_participants').insert(parts) as never);
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const S = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));

  return (
    <Modal open wide onClose={onClose} title={ev ? t('edit') : t('new_event')} footer={<Button loading={busy} onClick={save}>{t('save')}</Button>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'details', label: t('description') }, ...(ev ? [{ id: 'settings' as const, label: t('event_settings') }] : []),
        { id: 'participants', label: t('participating_classes') }, ...(ev ? [{ id: 'danger' as const, label: t('danger_zone') }] : [])]} />
      <div className="mt-4 space-y-3">
        {tab === 'details' && (<>
          <TrInput label={t('event_name')} value={name as Record<string, string>} onChange={setName} />
          <TrInput label={t('description')} value={desc as Record<string, string>} onChange={setDesc} multiline />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('start_date')}><Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label={t('end_date')}><Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
            <Field label={t('status')}><Select value={status} onChange={(e) => setStatus(e.target.value)}>{['draft', 'active', 'closed', 'archived'].map((x) => <option key={x} value={x}>{t(`status_${x}` as never)}</option>)}</Select></Field>
          </div>
          <Toggle checked={isDefault} onChange={setDefault} label={t('set_default')} />
        </>)}
        {tab === 'settings' && s && (<div className="grid gap-x-8 sm:grid-cols-2">
          <div>
            <Field label={t('feedback_mode')}><Select value={s.feedback_mode} onChange={(e) => S('feedback_mode')(e.target.value as Settings['feedback_mode'])}><option value="immediate">{t('feedback_immediate')}</option><option value="end">{t('feedback_end')}</option></Select></Field>
            <Toggle checked={s.hints_enabled} onChange={S('hints_enabled')} label={t('hints_enabled')} />
            <Toggle checked={s.enforce_order} onChange={S('enforce_order')} label={t('enforce_order')} />
            <Toggle checked={s.teacher_export_allowed} onChange={S('teacher_export_allowed')} label={t('teacher_export')} />
            <Field label={t('certificate_min')}><Input type="number" min={0} value={s.certificate_min_stamps} onChange={(e) => S('certificate_min_stamps')(Number(e.target.value))} /></Field>
            <Field label={t('completion_required')}><Input type="number" min={1} value={s.completion_required_stamps ?? ''} onChange={(e) => S('completion_required_stamps')(e.target.value ? Number(e.target.value) : null)} /></Field>
          </div>
          <div>
            <Toggle checked={s.leaderboard_enabled} onChange={S('leaderboard_enabled')} label={t('leaderboard_enabled')} />
            <Toggle checked={s.team_mode_enabled} onChange={S('team_mode_enabled')} label={t('team_mode')} />
            <Field label={t('name_mode')}><Select value={s.leaderboard_name_mode} onChange={(e) => S('leaderboard_name_mode')(e.target.value as Settings['leaderboard_name_mode'])}>
              <option value="nickname">{t('name_nickname')}</option><option value="first_name">{t('name_first')}</option><option value="hidden">{t('name_hidden')}</option></Select></Field>
            <Toggle checked={s.live_hide_names} onChange={S('live_hide_names')} label={t('live_hide_names')} />
          </div>
        </div>)}
        {tab === 'participants' && (<>
          <InfoBox>{t('all_students_note')}</InfoBox>
          <div className="label">{t('participating_classes')}</div>
          <div className="flex flex-wrap gap-2">{classes.data?.map((c) => (
            <label key={c.id} className={cx('chip cursor-pointer border px-3 py-1.5 text-sm', partClasses.has(c.id) ? 'border-turq-400 bg-turq-50' : 'border-navy-100')}>
              <input type="checkbox" className="sr-only" checked={partClasses.has(c.id)} onChange={(e) => { const n = new Set(partClasses); if (e.target.checked) n.add(c.id); else n.delete(c.id); setPartClasses(n); }} />{c.name}</label>))}
          </div>
          <div className="label mt-3">{t('participating_teachers')}</div>
          <div className="flex flex-wrap gap-2">{teachers.data?.map((c) => (
            <label key={c.id} className={cx('chip cursor-pointer border px-3 py-1.5 text-sm', partTeachers.has(c.id) ? 'border-turq-400 bg-turq-50' : 'border-navy-100')}>
              <input type="checkbox" className="sr-only" checked={partTeachers.has(c.id)} onChange={(e) => { const n = new Set(partTeachers); if (e.target.checked) n.add(c.id); else n.delete(c.id); setPartTeachers(n); }} />{c.first_name} {c.last_name}</label>))}
          </div>
        </>)}
        {tab === 'danger' && ev && (
          <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-4">
            <div className="font-semibold text-red-800">{t('reset_progress')}</div>
            <p className="text-sm text-red-800">{t('reset_warning')}</p>
            <div className="flex gap-2"><Input value={confirmReset} onChange={(e) => setConfirmReset(e.target.value)} placeholder="RESET" dir="ltr" className="w-40" />
              <Button variant="danger" disabled={confirmReset !== 'RESET'} onClick={async () => {
                try { const r = await rpc<{ stamps_deleted: number; attempts_deleted: number }>('admin_reset_event_progress', { p_event_id: ev.id, p_confirm: confirmReset }); setMsg(`✓ ${r.stamps_deleted} / ${r.attempts_deleted}`); setConfirmReset(''); }
                catch (e) { setErr(errorText(e, t)); }
              }}>{t('reset_progress')}</Button></div>
            {msg && <InfoBox tone="success">{msg}</InfoBox>}
          </div>
        )}
        <ErrorBox>{err}</ErrorBox>
      </div>
    </Modal>
  );
}

import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import { PageHeader } from '../../components/Shell';
import { Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageLoader, cx } from '../../components/ui';

type Cls = { id: string; name: string; grade: string | null; class_members: { profile_id: string; member_role: string; profiles: { first_name: string; last_name: string; role: string } }[] };
type P = { id: string; first_name: string; last_name: string; role: string };

export default function Classes() {
  const { t } = useI18n();
  const list = useAsync(() => q<Cls[]>(supabase.from('classes').select('id, name, grade, class_members(profile_id, member_role, profiles(first_name, last_name, role))').order('name') as never));
  const people = useAsync(() => q<P[]>(supabase.from('profiles').select('id, first_name, last_name, role').in('role', ['student', 'teacher']).eq('is_active', true).order('first_name') as never));
  const [edit, setEdit] = useState<Cls | 'new' | null>(null);
  const [err, setErr] = useState('');
  if (list.loading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_classes')} actions={<Button variant="turq" onClick={() => setEdit('new')}>＋ {t('add')}</Button>} />
      <ErrorBox>{err}</ErrorBox>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.data?.map((c) => {
          const teachers = c.class_members.filter((m) => m.member_role === 'teacher');
          return (
            <Card key={c.id} className="space-y-2 p-4">
              <div className="flex items-start justify-between"><div><div className="text-lg font-bold">{c.name}</div><div className="text-xs text-slate-500">{t('grade')} {c.grade ?? '—'}</div></div>
                <span className="chip bg-navy-50 text-navy-700">{t('members_count', { n: c.class_members.filter((m) => m.member_role === 'student').length })}</span></div>
              <div className="text-sm">🧑‍🏫 {teachers.map((m) => `${m.profiles.first_name} ${m.profiles.last_name}`).join(', ') || '—'}</div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEdit(c)}>{t('edit')}</Button>
                <Button size="sm" variant="ghost" className="!text-red-600" onClick={async () => { if (!confirm(`${t('delete')} ${c.name}?`)) return; try { await q(supabase.from('classes').delete().eq('id', c.id) as never); void list.reload(); } catch (e) { setErr((e as Error).message); } }}>{t('delete')}</Button>
              </div>
            </Card>
          );
        })}
      </div>
      {!list.data?.length && <EmptyState>{t('no_data')}</EmptyState>}
      {edit && <ClassModal cls={edit === 'new' ? null : edit} people={people.data ?? []} onClose={() => { setEdit(null); void list.reload(); }} />}
    </div>
  );
}

function ClassModal({ cls, people, onClose }: { cls: Cls | null; people: P[]; onClose: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(cls?.name ?? '');
  const [grade, setGrade] = useState(cls?.grade ?? '');
  const [members, setMembers] = useState<Set<string>>(new Set(cls?.class_members.map((m) => m.profile_id) ?? []));
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    setBusy(true); setErr('');
    try {
      let id = cls?.id;
      if (id) await q(supabase.from('classes').update({ name, grade: grade || null }).eq('id', id) as never);
      else id = (await q<{ id: string }>(supabase.from('classes').insert({ name, grade: grade || null }).select('id').single() as never)).id;
      const before = new Set(cls?.class_members.map((m) => m.profile_id) ?? []);
      const add = [...members].filter((x) => !before.has(x)), del = [...before].filter((x) => !members.has(x));
      if (add.length) await q(supabase.from('class_members').insert(add.map((pid) => ({ class_id: id, profile_id: pid, member_role: people.find((p) => p.id === pid)?.role === 'teacher' ? 'teacher' : 'student' }))) as never);
      if (del.length) await q(supabase.from('class_members').delete().eq('class_id', id!).in('profile_id', del) as never);
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const shown = people.filter((p) => `${p.first_name} ${p.last_name}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Modal open wide onClose={onClose} title={cls ? cls.name : t('add')} footer={<Button loading={busy} disabled={!name} onClick={save}>{t('save')}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('class_name')}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t('grade')}><Input value={grade} onChange={(e) => setGrade(e.target.value)} /></Field>
      </div>
      <div className="mt-4"><div className="label">{t('assign_teacher')} / {t('assign_students')}</div>
        <Input placeholder={t('search')} value={filter} onChange={(e) => setFilter(e.target.value)} className="mb-2" />
        <div className="grid max-h-72 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3">{shown.map((p) => (
          <label key={p.id} className={cx('flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm', members.has(p.id) ? 'border-turq-400 bg-turq-50' : 'border-navy-100')}>
            <input type="checkbox" checked={members.has(p.id)} onChange={(e) => { const n = new Set(members); if (e.target.checked) n.add(p.id); else n.delete(p.id); setMembers(n); }} />
            {p.role === 'teacher' ? '🧑‍🏫' : '🎒'} {p.first_name} {p.last_name}
          </label>))}
        </div>
      </div>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}

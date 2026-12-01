import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { backend } from '../../lib/backend';
import { adminUsers, ApiError } from '../../lib/api';
import { exportCsv, parseSpreadsheet, elementsToPdf } from '../../lib/export';
import type { Profile } from '../../lib/types';
import { AppMark } from '../../components/Brand';
import { PageHeader } from '../../components/Shell';
import { Button, Card, EmptyState, ErrorBox, Field, InfoBox, Input, Modal, PageLoader, Select, cx } from '../../components/ui';

type Row = Profile & { class_members: { class_id: string; classes: { name: string } }[] };
type NewUser = { first_name: string; last_name?: string; nickname?: string; class_name?: string; username?: string; password?: string; role: string };
type Created = { id: string; username: string; password: string; first_name: string; last_name: string; class_name: string | null };

function edgeError(e: unknown, t: (k: never) => string) {
  if (e instanceof ApiError && e.code === 'edge_missing') return t('edge_function_missing' as never);
  return (e as Error).message;
}

export function LoginCards({ creds, innerRef }: { creds: Created[]; innerRef: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useI18n();
  const pages: Created[][] = [];
  for (let i = 0; i < creds.length; i += 8) pages.push(creds.slice(i, i + 8));
  return (
    <div ref={innerRef} className="pointer-events-none fixed -start-[10000px] top-0" aria-hidden>
      {pages.map((pg, i) => (
        <div key={i} data-pdf-page className="grid h-[1123px] w-[794px] grid-cols-2 grid-rows-4 gap-4 bg-white p-8">
          {pg.map((c) => (
            <div key={c.id} className="flex flex-col justify-between rounded-2xl border-2 border-dashed border-navy-300 p-4">
              <div className="flex items-center gap-3"><AppMark size={48} /><div><div className="font-display text-sm font-bold tracking-widest">AJYAL PASSPORT</div><div className="text-xs text-slate-500">{t('school')}</div></div></div>
              <div className="text-lg font-bold">{c.first_name} {c.last_name} <span className="text-sm font-normal text-slate-500">{c.class_name}</span></div>
              <div className="space-y-1 font-mono text-base" dir="ltr">
                <div><span className="text-xs text-slate-500">{t('username')}: </span><b>{c.username}</b></div>
                <div><span className="text-xs text-slate-500">{t('password')}: </span><b>{c.password}</b></div>
              </div>
              <div className="text-[10px] text-slate-400" dir="ltr">{window.location.origin}</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function CredentialsModal({ creds, onClose }: { creds: Created[]; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open wide onClose={onClose} title={t('credentials_title')} footer={<>
      <Button variant="outline" onClick={() => exportCsv(creds.map(({ first_name, last_name, class_name, username, password }) => ({ first_name, last_name, class: class_name ?? '', username, password })), 'ajyal-logins.csv')}>{t('export_csv')}</Button>
      <Button variant="gold" loading={busy} onClick={async () => { setBusy(true); try { await new Promise((r) => setTimeout(r, 100)); await elementsToPdf(Array.from(ref.current!.querySelectorAll('[data-pdf-page]')), 'ajyal-login-cards.pdf'); } finally { setBusy(false); } }}>🖨 {t('download_cards')}</Button>
      <Button onClick={onClose}>{t('done')}</Button></>}>
      <InfoBox tone="warn">⚠️ {t('credentials_warning')}</InfoBox>
      <table className="table-base mt-3"><thead><tr><th>{t('name')}</th><th>{t('class')}</th><th>{t('username')}</th><th>{t('password')}</th></tr></thead>
        <tbody>{creds.map((c) => <tr key={c.id}><td>{c.first_name} {c.last_name}</td><td>{c.class_name}</td><td className="font-mono" dir="ltr">{c.username}</td><td className="font-mono" dir="ltr">{c.password}</td></tr>)}</tbody></table>
      <LoginCards creds={creds} innerRef={ref} />
    </Modal>
  );
}

export default function Users({ role }: { role: 'student' | 'teacher' }) {
  const { t } = useI18n();
  const list = useAsync(() => q<Row[]>(backend.from('profiles').select('*, class_members(class_id, classes(name))').in('role', role === 'student' ? ['student'] : ['teacher', 'admin']).order('last_name') as never), [role]);
  const classes = useAsync(() => q<{ id: string; name: string }[]>(backend.from('classes').select('id, name').order('name') as never));
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [creds, setCreds] = useState<Created[] | null>(null);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = useMemo(() => (list.data ?? []).filter((r) => {
    const s = search.toLowerCase();
    if (s && !`${r.first_name} ${r.last_name} ${r.username} ${r.passport_number}`.toLowerCase().includes(s)) return false;
    if (classFilter && !r.class_members.some((m) => m.class_id === classFilter)) return false;
    return true;
  }), [list.data, search, classFilter]);

  async function create(users: NewUser[]) {
    const r = await adminUsers<{ created: Created[]; failed: { row: number; error: string; username?: string }[] }>({ action: 'create_users', users });
    if (r.failed.length) setErr(r.failed.map((f) => `#${f.row} ${f.username ?? ''}: ${f.error}`).join('\n'));
    if (r.created.length) setCreds(r.created);
    await list.reload();
  }
  async function act(row: Row, body: Record<string, unknown>, after?: (r: Record<string, unknown>) => void) {
    setBusyId(row.id); setErr('');
    try { const r = await adminUsers<Record<string, unknown>>({ user_id: row.id, ...body }); after?.(r); await list.reload(); }
    catch (e) { setErr(edgeError(e, t as never)); } finally { setBusyId(null); }
  }

  if (list.loading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <PageHeader title={role === 'student' ? t('nav_students') : t('nav_teachers')} subtitle={`${rows.length}`}
        actions={<>
          <Button variant="outline" onClick={() => setImporting(true)}>📥 {t('import_csv')}</Button>
          <Button variant="turq" onClick={() => setAdding(true)}>＋ {role === 'student' ? t('add_student') : t('add_teacher')}</Button>
        </>} />
      <ErrorBox>{err && <pre className="whitespace-pre-wrap font-sans">{err}</pre>}</ErrorBox>
      <Card className="p-3">
        <div className="mb-3 flex flex-wrap gap-2">
          <Input placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
          <Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="w-auto"><option value="">{t('class')}: {t('all')}</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </div>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>{t('name')}</th><th>{t('username')}</th><th>{t('classes')}</th>{role === 'student' && <th>{t('passport_no')}</th>}<th>{t('status')}</th><th>{t('actions')}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className={cx(!r.is_active && 'opacity-60')}>
                <td className="font-medium">{r.first_name} {r.last_name}{r.nickname && <span className="text-slate-400"> · {r.nickname}</span>}
                  {role !== 'student' && <span className={cx('chip ms-2', r.role === 'admin' ? 'bg-gold-100 text-gold-800' : 'bg-turq-50 text-turq-800')}>{r.role === 'admin' ? t('role_admin') : t('role_teacher')}</span>}</td>
                <td className="font-mono text-xs" dir="ltr">{r.username}</td>
                <td>{r.class_members.map((m) => m.classes.name).join(', ')}</td>
                {role === 'student' && <td className="font-mono text-xs">{r.passport_number}</td>}
                <td><span className={cx('chip', r.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600')}>{r.is_active ? t('active') : t('inactive')}</span></td>
                <td><div className="flex flex-wrap gap-1">
                  {role === 'student' && <Link to={`/a/students/${r.id}`} className="btn-outline btn-sm">{t('view')}</Link>}
                  <Button size="sm" variant="outline" onClick={() => setEditing(r)}>{t('edit')}</Button>
                  <Button size="sm" variant="outline" loading={busyId === r.id} onClick={() => act(r, { action: 'reset_password' }, (x) => setCreds([{ id: r.id, username: r.username, password: String(x.password), first_name: r.first_name, last_name: r.last_name, class_name: r.class_members.map((m) => m.classes.name).join(', ') }]))}>🔑 {t('reset_password')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => act(r, { action: 'set_active', active: !r.is_active })}>{r.is_active ? t('deactivate') : t('activate')}</Button>
                  <Button size="sm" variant="ghost" className="!text-red-600" onClick={() => confirm(t('confirm_delete_user')) && act(r, { action: 'delete_user' })}>{t('delete')}</Button>
                </div></td>
              </tr>))}
            </tbody>
          </table>
          {!rows.length && <EmptyState>{t('no_data')}</EmptyState>}
        </div>
      </Card>

      {adding && <AddUserModal role={role} classes={classes.data ?? []} onClose={() => setAdding(false)} onCreate={async (u) => { await create([u]); setAdding(false); }} />}
      {importing && <ImportModal role={role} onClose={() => setImporting(false)} onCreate={async (us) => { await create(us); setImporting(false); }} />}
      {editing && <EditUserModal row={editing} classes={classes.data ?? []} onClose={() => { setEditing(null); void list.reload(); }} />}
      {creds && <CredentialsModal creds={creds} onClose={() => setCreds(null)} />}
    </div>
  );
}

function AddUserModal({ role, classes, onClose, onCreate }: { role: string; classes: { id: string; name: string }[]; onClose: () => void; onCreate: (u: NewUser) => Promise<void> }) {
  const { t } = useI18n();
  const [u, setU] = useState<NewUser>({ first_name: '', last_name: '', role, class_name: classes[0]?.name ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof NewUser) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setU({ ...u, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={role === 'student' ? t('add_student') : t('add_teacher')}
      footer={<Button variant="turq" loading={busy} disabled={!u.first_name} onClick={async () => { setBusy(true); setErr(''); try { await onCreate(u.role === 'admin' ? { ...u, class_name: '' } : u); } catch (e) { setErr(edgeError(e, t as never)); } finally { setBusy(false); } }}>{t('create')}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('first_name')}><Input value={u.first_name} onChange={set('first_name')} required /></Field>
        <Field label={t('last_name')}><Input value={u.last_name} onChange={set('last_name')} /></Field>
        <Field label={`${t('nickname')} (${t('optional')})`}><Input value={u.nickname ?? ''} onChange={set('nickname')} /></Field>
        {role !== 'student' && <Field label={t('role')}><Select value={u.role} onChange={set('role')}>
          <option value="teacher">{t('role_teacher')}</option><option value="admin">{t('role_admin')}</option></Select></Field>}
        {u.role !== 'admin' && <Field label={t('class')}><Input list="class-list" value={u.class_name} onChange={set('class_name')} /><datalist id="class-list">{classes.map((c) => <option key={c.id} value={c.name} />)}</datalist></Field>}
        <Field label={`${t('username')} (${t('optional')})`}><Input dir="ltr" value={u.username ?? ''} onChange={set('username')} /></Field>
        <Field label={`${t('password')} (${t('optional')})`}><Input dir="ltr" value={u.password ?? ''} onChange={set('password')} /></Field>
      </div>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}

function ImportModal({ role, onClose, onCreate }: { role: string; onClose: () => void; onCreate: (u: NewUser[]) => Promise<void> }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<NewUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function onFile(f: File) {
    setErr('');
    try {
      const data = await parseSpreadsheet(f);
      setRows(data.map((r) => ({ first_name: r.first_name ?? r.firstname ?? r['first name'] ?? r.name ?? '', last_name: r.last_name ?? r.lastname ?? r.surname ?? '',
        class_name: r.class ?? r.class_name ?? '', username: r.username ?? '', password: r.password ?? '', nickname: r.nickname ?? '',
        role: role !== 'student' && String(r.role ?? '').toLowerCase() === 'admin' ? 'admin' : role })).filter((r) => r.first_name));
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal open wide onClose={onClose} title={t('import_csv')}
      footer={<Button variant="turq" disabled={!rows.length} loading={busy} onClick={async () => { setBusy(true); try { await onCreate(rows); } catch (e) { setErr(edgeError(e, t as never)); } finally { setBusy(false); } }}>{t('import_run', { n: rows.length })}</Button>}>
      <InfoBox>{t('import_help')}</InfoBox>
      <input type="file" accept=".csv,.xlsx,.xls" className="mt-3 block" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <ErrorBox>{err}</ErrorBox>
      {rows.length > 0 && (
        <div className="mt-3 max-h-80 overflow-auto"><div className="mb-1 text-sm font-semibold">{t('import_preview', { n: rows.length })}</div>
          <table className="table-base"><thead><tr><th>{t('first_name')}</th><th>{t('last_name')}</th><th>{t('class')}</th><th>{t('username')}</th></tr></thead>
            <tbody>{rows.slice(0, 200).map((r, i) => <tr key={i}><td>{r.first_name}</td><td>{r.last_name}</td><td>{r.class_name}</td><td className="font-mono text-xs">{r.username || '—'}</td></tr>)}</tbody></table></div>
      )}
    </Modal>
  );
}

function EditUserModal({ row, classes, onClose }: { row: Row; classes: { id: string; name: string }[]; onClose: () => void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ first_name: row.first_name, last_name: row.last_name, nickname: row.nickname ?? '' });
  const [sel, setSel] = useState<string[]>(row.class_members.map((m) => m.class_id));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    setBusy(true); setErr('');
    try {
      await q(backend.from('profiles').update({ first_name: f.first_name, last_name: f.last_name, nickname: f.nickname || null }).eq('id', row.id) as never);
      const before = row.class_members.map((m) => m.class_id);
      const add = sel.filter((x) => !before.includes(x)), del = before.filter((x) => !sel.includes(x));
      if (add.length) await q(backend.from('class_members').insert(add.map((class_id) => ({ class_id, profile_id: row.id, member_role: row.role === 'teacher' ? 'teacher' : 'student' }))) as never);
      if (del.length) await q(backend.from('class_members').delete().eq('profile_id', row.id).in('class_id', del) as never);
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`${t('edit')} · ${row.username}`} footer={<Button loading={busy} onClick={save}>{t('save')}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('first_name')}><Input value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} /></Field>
        <Field label={t('last_name')}><Input value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} /></Field>
        <Field label={t('nickname')}><Input value={f.nickname} onChange={(e) => setF({ ...f, nickname: e.target.value })} /></Field>
      </div>
      <div className="mt-3"><div className="label">{t('classes')}</div>
        <div className="flex flex-wrap gap-2">{classes.map((c) => (
          <label key={c.id} className={cx('chip cursor-pointer border px-3 py-1.5 text-sm', sel.includes(c.id) ? 'border-turq-400 bg-turq-50' : 'border-navy-100')}>
            <input type="checkbox" className="sr-only" checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} />{c.name}
          </label>))}
        </div>
      </div>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}

import { useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { useI18n, type Translatable } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { useAsync, usePassport, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import { rpc, errorText } from '../../lib/api';
import { PassportBook } from '../../components/PassportBook';
import { Flag } from '../../components/Brand';
import { Button, Card, EmptyState, ErrorBox, Modal, PageLoader, Select, Tabs, cx } from '../../components/ui';

type AttemptRow = {
  id: string; attempt_number: number; status: string; score_pct: number | null; passed: boolean | null; fail_reason: string | null; started_at: string; submitted_at: string | null;
  stations: { countries: { iso2: string; country_translations: { lang: string; name: string }[] } };
  student_answers: { question_id: string; response: Record<string, unknown>; is_correct: boolean; points_awarded: number; questions: { prompt: Translatable; type: string; question_options: { id: string; label: Translatable; is_correct: boolean }[]; config: Record<string, { id: string; label: Translatable }[]> } }[];
};

function describe(resp: Record<string, unknown>, qq: AttemptRow['student_answers'][number]['questions'], tr: (v: Translatable) => string) {
  const opt = (id: unknown) => tr(qq.question_options.find((o) => o.id === id)?.label);
  const item = (arr: string, id: string) => tr((qq.config[arr] ?? []).find((x) => x.id === id)?.label) || id;
  if ('option_id' in resp) return opt(resp.option_id);
  if ('option_ids' in resp) return (resp.option_ids as string[]).map(opt).join(', ');
  if ('text' in resp) return String(resp.text);
  if ('order' in resp) return (resp.order as string[]).map((id) => item('items', id)).join(' → ');
  if ('pairs' in resp) return Object.entries(resp.pairs as Record<string, string>).map(([l, r]) => `${item('left', l)} ↔ ${item('right', r)}`).join('; ');
  if ('placement' in resp) return Object.entries(resp.placement as Record<string, string>).map(([i, z]) => `${item('items', i)} → ${item('zones', z)}`).join('; ');
  if ('id' in resp) return `#${resp.id}`;
  return JSON.stringify(resp);
}

export default function StudentDetail() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const eventId = params.get('event');
  const { t, tr, lang, fmtDate } = useI18n();
  const { profile } = useAuth();
  const [tab, setTab] = useState<'passport' | 'answers'>('passport');
  const [open, setOpen] = useState<AttemptRow | null>(null);
  const [grant, setGrant] = useState(false);
  const passport = usePassport(eventId, id);
  const attempts = useAsync(() => q<AttemptRow[]>(supabase.from('student_attempts')
    .select('id, attempt_number, status, score_pct, passed, fail_reason, started_at, submitted_at, stations(countries(iso2, country_translations(lang, name))), student_answers(question_id, response, is_correct, points_awarded, questions(prompt, type, config, question_options(id, label, is_correct)))')
    .eq('student_id', id).order('started_at', { ascending: false }) as never), [id]);

  if (passport.loading) return <PageLoader />;
  if (passport.error || !passport.data) return <ErrorBox>{errorText(passport.error, t)}</ErrorBox>;
  const p = passport.data;
  const cname = (a: AttemptRow) => a.stations.countries.country_translations.find((x) => x.lang === lang)?.name ?? a.stations.countries.iso2;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={profile?.role === 'admin' ? '/a' : '/t'} className="text-sm text-turq-700">← {t('back')}</Link>
          <h1 className="text-2xl font-bold">{p.student.first_name} {p.student.last_name}</h1>
          <p className="font-mono text-sm text-slate-500">{p.student.username} · {p.student.passport_number} · {p.student.classes.map((c) => c.name).join(', ')}</p>
        </div>
        {profile?.role === 'admin' && p.event && <Button variant="outline" onClick={() => setGrant(true)}>🏅 {t('grant')}</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'passport', label: `🛂 ${t('passport')}` }, { id: 'answers', label: `📝 ${t('attempts')}` }]} />
      {tab === 'passport' ? (p.event ? <PassportBook p={p} /> : <EmptyState>{t('no_event')}</EmptyState>) : (
        <Card className="overflow-x-auto p-2">
          {attempts.loading ? <PageLoader /> : attempts.error ? <ErrorBox>{errorText(attempts.error, t)}</ErrorBox> : (
            <table className="table-base">
              <thead><tr><th>{t('country')}</th><th>{t('attempt')}</th><th>{t('date')}</th><th>{t('score')}</th><th>{t('status')}</th><th /></tr></thead>
              <tbody>{(attempts.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td><span className="flex items-center gap-2"><Flag iso2={a.stations.countries.iso2} className="h-4 w-6" />{cname(a)}</span></td>
                  <td>#{a.attempt_number}</td><td className="text-xs">{fmtDate(a.started_at, true)}</td>
                  <td className="font-semibold">{a.score_pct != null ? `${a.score_pct}%` : '—'}</td>
                  <td><span className={cx('chip', a.passed ? 'bg-emerald-100 text-emerald-800' : a.status === 'in_progress' ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800')}>
                    {a.status === 'in_progress' ? t('legend_in_progress') : a.passed ? t('passed') : t('failed')}</span>{a.fail_reason && <span className="ms-1 text-[11px] text-slate-400">{a.fail_reason}</span>}</td>
                  <td><Button size="sm" variant="outline" onClick={() => setOpen(a)}>{t('review')}</Button></td>
                </tr>))}
              </tbody>
            </table>
          )}
          {!attempts.loading && !attempts.data?.length && <EmptyState>{t('no_data')}</EmptyState>}
        </Card>
      )}
      <Modal wide open={!!open} onClose={() => setOpen(null)} title={open ? `${cname(open)} · ${t('attempt')} #${open.attempt_number}` : ''}>
        {open && (
          <ol className="space-y-3">{open.student_answers.map((ans, i) => (
            <li key={ans.question_id} className={cx('rounded-xl border p-3', ans.is_correct ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50/50')}>
              <div className="font-medium">{i + 1}. {tr(ans.questions.prompt)} <span className="chip bg-white text-slate-500">{t(`type_${ans.questions.type}` as never)}</span></div>
              <div className="mt-1 text-sm">{ans.is_correct ? '✅' : '❌'} {describe(ans.response, ans.questions, tr)} <span className="text-slate-400">(+{ans.points_awarded})</span></div>
            </li>))}
            {!open.student_answers.length && <EmptyState>{t('no_data')}</EmptyState>}
          </ol>
        )}
      </Modal>
      {grant && p.event && <GrantModal studentId={id} eventId={p.event.id} achievements={p.achievements.filter((a) => !a.earned_at)} onClose={() => { setGrant(false); void passport.reload(); }} />}
    </div>
  );
}

function GrantModal({ studentId, eventId, achievements, onClose }: { studentId: string; eventId: string; achievements: { id: string; name: Translatable; icon: string }[]; onClose: () => void }) {
  const { t, tr } = useI18n();
  const [sel, setSel] = useState(achievements[0]?.id ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={t('grant')} footer={<Button loading={busy} disabled={!sel} onClick={async () => {
      setBusy(true);
      try { await rpc('admin_grant_achievement', { p_student: studentId, p_achievement: sel, p_event: eventId }); onClose(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
    }}>{t('confirm')}</Button>}>
      <Select value={sel} onChange={(e) => setSel(e.target.value)}>{achievements.map((a) => <option key={a.id} value={a.id}>{a.icon} {tr(a.name)}</option>)}</Select>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}

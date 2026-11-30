import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useI18n, type Translatable } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import { rpc, errorText } from '../../lib/api';
import { QUESTION_TYPES, type AttemptPayload, type AttemptResult, type CheckedAnswer, type QuestionType } from '../../lib/types';
import type { QDraft } from '../../lib/grading';
import { Flag } from '../../components/Brand';
import { WorldMap } from '../../components/WorldMap';
import { PageHeader } from '../../components/Shell';
import { Button, Card, EmptyState, ErrorBox, Field, InfoBox, Input, Modal, PageLoader, Select, Textarea, Toggle, TrInput, cx } from '../../components/ui';
import { ActivityPlayer } from '../student/ActivityPlayer';
import { draftToPayload, gradeDraft } from '../../lib/grading';

type Tr = Record<string, string>;
type Opt = QDraft['options'][number];
type Activity = {
  id: string; station_id: string; title: Tr; intro: Tr; instructions: Tr; category: string; image_urls: string[]; audio_url: string | null; video_url: string | null;
  passing_score: number; time_limit_seconds: number | null; max_attempts: number | null; allow_retry: boolean; allow_improvement: boolean; scoring_policy: 'best' | 'latest';
  randomize_questions: boolean; randomize_options: boolean; question_pool_size: number | null; feedback_mode: 'immediate' | 'end' | null; status: 'draft' | 'published';
};
const CATS = ['general', 'culture', 'geography', 'language', 'history', 'science'];
const CHOICE: QuestionType[] = ['multiple_choice', 'image_recognition', 'audio_comprehension', 'video_comprehension'];

export async function uploadMedia(file: File, bucket = 'media') {
  const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, '_')}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw error;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

function UploadButton({ onUrl, accept }: { onUrl: (u: string) => void; accept: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <label className={cx('btn-outline btn-sm cursor-pointer', busy && 'opacity-50')}>
      {busy ? t('uploading') : `⬆ ${t('upload')}`}
      <input type="file" accept={accept} className="sr-only" onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        setBusy(true);
        try { onUrl(await uploadMedia(f)); } catch (err) { alert((err as Error).message); } finally { setBusy(false); }
      }} />
    </label>
  );
}

function TrRow({ value, onChange, placeholder }: { value: Tr; onChange: (v: Tr) => void; placeholder?: string }) {
  return (
    <div className="grid flex-1 grid-cols-1 gap-1 sm:grid-cols-3">
      {(['ar', 'he', 'en'] as const).map((l) => (
        <input key={l} className="input !min-h-[38px] !py-1.5 text-sm" dir={l === 'en' ? 'ltr' : 'rtl'} placeholder={`${placeholder ?? ''} (${l})`} value={value?.[l] ?? ''} onChange={(e) => onChange({ ...value, [l]: e.target.value })} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- page
export default function ActivityBuilder() {
  const { stationId = '' } = useParams();
  const { t, tr, lang } = useI18n();
  const station = useAsync(() => q<{ id: string; event_id: string; countries: { iso2: string; country_translations: { lang: string; name: string }[] } }>(
    supabase.from('stations').select('id, event_id, countries(iso2, country_translations(lang, name))').eq('id', stationId).single() as never), [stationId]);
  const act = useAsync(() => q<Activity>(supabase.from('activities').select('*').eq('station_id', stationId).single() as never), [stationId]);
  const qs = useAsync(async () => act.data ? q<QDraft[]>(supabase.from('questions').select('*, options:question_options(id, label, image_url, is_correct, sort_order)').eq('activity_id', act.data.id).order('sort_order') as never) : [], [act.data?.id]);
  const templates = useAsync(() => q<QDraft[]>(supabase.from('questions').select('id, type, prompt').eq('is_template', true) as never));
  const [a, setA] = useState<Activity | null>(null);
  const [editing, setEditing] = useState<QDraft | null>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const cur = a ?? act.data;

  if (act.loading || station.loading) return <PageLoader />;
  if (!cur || !station.data) return <ErrorBox>{errorText(act.error ?? station.error, t)}</ErrorBox>;
  const cname = station.data.countries.country_translations.find((x) => x.lang === lang)?.name ?? station.data.countries.iso2;
  const set = <K extends keyof Activity>(k: K, v: Activity[K]) => { setA({ ...cur, [k]: v }); setSaved(false); };
  const questions = (qs.data ?? []).map((x) => ({ ...x, options: [...(x.options ?? [])].sort((p, r) => ((p as Opt & { sort_order: number }).sort_order ?? 0) - ((r as Opt & { sort_order: number }).sort_order ?? 0)) }));

  async function saveActivity(extra: Partial<Activity> = {}) {
    setBusy(true); setErr('');
    try {
      const { id, station_id: _s, ...rest } = { ...cur!, ...extra } as Activity; void _s;
      await q(supabase.from('activities').update(rest).eq('id', id) as never);
      setA({ ...cur!, ...extra }); setSaved(true);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function move(i: number, d: number) {
    const j = i + d; if (j < 0 || j >= questions.length) return;
    await Promise.all([
      supabase.from('questions').update({ sort_order: j + 1 }).eq('id', questions[i].id!),
      supabase.from('questions').update({ sort_order: i + 1 }).eq('id', questions[j].id!),
    ]);
    void qs.reload();
  }
  const newDraft = (type: QuestionType): QDraft => ({
    activity_id: cur.id, type, prompt: {}, media_url: null, points: 10, is_mandatory: false, is_bonus: false, hint: {}, explanation: {}, correct_feedback: {}, incorrect_feedback: {},
    config: {}, answer_key: {}, time_limit_seconds: null, sort_order: questions.length + 1,
    options: type === 'true_false' ? [{ label: { en: 'True', ar: 'صح', he: 'נכון' }, is_correct: true }, { label: { en: 'False', ar: 'خطأ', he: 'לא נכון' }, is_correct: false }]
      : CHOICE.includes(type) || type === 'mini_game' ? [{ label: {}, is_correct: true }, { label: {}, is_correct: false }] : [],
  });

  const previewAttempt: AttemptPayload = {
    attempt_id: 'preview', attempt_number: 1, status: 'in_progress', started_at: new Date().toISOString(), deadline_at: null, server_now: new Date().toISOString(),
    feedback_mode: cur.feedback_mode ?? 'immediate', hints_enabled: true, passing_score: cur.passing_score, answered: {},
    questions: questions.map(draftToPayload),
  };
  const byId = new Map(previewAttempt.questions.map((p, i) => [p.id, questions[i]]));

  return (
    <div className="space-y-4">
      <Link to="/a/stations" className="text-sm text-turq-700">← {t('nav_stations')}</Link>
      <PageHeader title={<span className="flex items-center gap-3"><Flag iso2={station.data.countries.iso2} className="h-8 w-11" />{cname} · {t('activity')}</span>}
        actions={<>
          <Button variant="outline" onClick={() => setPreview(true)} disabled={!questions.length}>👁 {t('live_preview')}</Button>
          <Button variant={cur.status === 'published' ? 'outline' : 'gold'} loading={busy} onClick={() => saveActivity({ status: cur.status === 'published' ? 'draft' : 'published' })}>
            {cur.status === 'published' ? t('unpublish') : `🚀 ${t('publish')}`}</Button>
        </>} />
      <ErrorBox>{err}</ErrorBox>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
        <Card className="space-y-4 p-4">
          <TrInput label={t('activity_title')} value={cur.title} onChange={(v) => set('title', v)} />
          <TrInput label={t('intro')} value={cur.intro} onChange={(v) => set('intro', v)} multiline />
          <TrInput label={t('instructions')} value={cur.instructions} onChange={(v) => set('instructions', v)} multiline />
          <Field label={t('category')}><Select value={cur.category} onChange={(e) => set('category', e.target.value)}>{CATS.map((c) => <option key={c} value={c}>{t(`cat_${c}` as never)}</option>)}</Select></Field>
          <details className="rounded-xl border border-navy-100 p-3"><summary className="cursor-pointer font-semibold">🎞 {t('media')}</summary>
            <div className="mt-3 space-y-3">
              <Field label={t('image_urls')}><Textarea dir="ltr" value={cur.image_urls.join('\n')} onChange={(e) => set('image_urls', e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))} /></Field>
              <UploadButton accept="image/*" onUrl={(u) => set('image_urls', [...cur.image_urls, u])} />
              <Field label={t('audio_url')}><div className="flex gap-2"><Input dir="ltr" value={cur.audio_url ?? ''} onChange={(e) => set('audio_url', e.target.value || null)} /><UploadButton accept="audio/*" onUrl={(u) => set('audio_url', u)} /></div></Field>
              <Field label={t('video_url')}><div className="flex gap-2"><Input dir="ltr" value={cur.video_url ?? ''} onChange={(e) => set('video_url', e.target.value || null)} /><UploadButton accept="video/*" onUrl={(u) => set('video_url', u)} /></div></Field>
            </div>
          </details>
          <details className="rounded-xl border border-navy-100 p-3" open><summary className="cursor-pointer font-semibold">🎯 {t('scoring')}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label={`${t('passing_score', { n: '' })}`}><Input type="number" min={0} max={100} value={cur.passing_score} onChange={(e) => set('passing_score', Number(e.target.value))} /></Field>
              <Field label={t('time_limit_sec')}><Input type="number" min={30} value={cur.time_limit_seconds ?? ''} onChange={(e) => set('time_limit_seconds', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label={t('max_attempts')}><Input type="number" min={1} value={cur.max_attempts ?? ''} onChange={(e) => set('max_attempts', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label={t('pool_size')}><Input type="number" min={1} value={cur.question_pool_size ?? ''} onChange={(e) => set('question_pool_size', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label={t('scoring_policy')}><Select value={cur.scoring_policy} onChange={(e) => set('scoring_policy', e.target.value as Activity['scoring_policy'])}><option value="best">{t('policy_best')}</option><option value="latest">{t('policy_latest')}</option></Select></Field>
              <Field label={t('feedback_override')}><Select value={cur.feedback_mode ?? ''} onChange={(e) => set('feedback_mode', (e.target.value || null) as Activity['feedback_mode'])}><option value="">—</option><option value="immediate">{t('feedback_immediate')}</option><option value="end">{t('feedback_end')}</option></Select></Field>
            </div>
            <Toggle checked={cur.allow_retry} onChange={(v) => set('allow_retry', v)} label={t('allow_retry')} />
            <Toggle checked={cur.allow_improvement} onChange={(v) => set('allow_improvement', v)} label={t('allow_improvement')} />
            <Toggle checked={cur.randomize_questions} onChange={(v) => set('randomize_questions', v)} label={t('randomize_questions')} />
            <Toggle checked={cur.randomize_options} onChange={(v) => set('randomize_options', v)} label={t('randomize_options')} />
          </details>
          <Button loading={busy} onClick={() => saveActivity()} className="w-full">{saved ? `✓ ${t('saved')}` : t('save')}</Button>
        </Card>

        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">{t('questions')} ({questions.length})</h2>
            <div className="flex gap-2">
              {(templates.data?.length ?? 0) > 0 && (
                <Select className="!min-h-[38px] w-auto !py-1.5" value="" onChange={async (e) => { if (!e.target.value) return; await rpc('admin_duplicate_question', { p_question_id: e.target.value, p_activity_id: cur.id, p_as_template: false }); void qs.reload(); }}>
                  <option value="">📋 {t('from_template')}</option>{templates.data!.map((x) => <option key={x.id} value={x.id}>{tr(x.prompt as Translatable).slice(0, 40)}</option>)}
                </Select>
              )}
              <Select className="!min-h-[38px] w-auto !py-1.5" value="" onChange={(e) => e.target.value && setEditing(newDraft(e.target.value as QuestionType))}>
                <option value="">＋ {t('add_question')}</option>{QUESTION_TYPES.map((ty) => <option key={ty} value={ty}>{t(`type_${ty}` as never)}</option>)}
              </Select>
            </div>
          </div>
          <ol className="space-y-2">
            {questions.map((x, i) => (
              <li key={x.id} className="flex items-start gap-2 rounded-xl border border-navy-100 p-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-white">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{tr(x.prompt) || '—'}</div>
                  <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
                    <span className="chip bg-navy-50 text-navy-700">{t(`type_${x.type}` as never)}</span><span className="chip bg-navy-50 text-navy-700">{x.points} {t('points')}</span>
                    {x.is_mandatory && <span className="chip bg-red-50 text-red-700">{t('mandatory')}</span>}{x.is_bonus && <span className="chip bg-gold-100 text-gold-800">{t('bonus')}</span>}
                  </div>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row">
                  <button className="btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="up">▲</button>
                  <button className="btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === questions.length - 1} aria-label="down">▼</button>
                  <button className="btn-outline btn-sm" onClick={() => setEditing(x)}>{t('edit')}</button>
                  <button className="btn-ghost btn-sm" title={t('duplicate')} onClick={async () => { await rpc('admin_duplicate_question', { p_question_id: x.id, p_activity_id: cur.id, p_as_template: false }); void qs.reload(); }}>⧉</button>
                  <button className="btn-ghost btn-sm" title={t('save_as_template')} onClick={async () => { await rpc('admin_duplicate_question', { p_question_id: x.id, p_activity_id: null, p_as_template: true }); void templates.reload(); }}>📋</button>
                  <button className="btn-ghost btn-sm !text-red-600" onClick={async () => { if (confirm(t('delete_question_confirm'))) { await supabase.from('questions').delete().eq('id', x.id!); void qs.reload(); } }} aria-label={t('delete')}>✕</button>
                </div>
              </li>
            ))}
          </ol>
          {!questions.length && <EmptyState icon="❓">{t('no_data')}</EmptyState>}
        </Card>
      </div>

      {editing && <QuestionEditor draft={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void qs.reload(); }} />}
      <Modal open={preview} wide onClose={() => setPreview(false)} title={`👁 ${t('live_preview')}`}>
        <InfoBox tone="warn">{t('preview_note')}</InfoBox>
        <div className="mx-auto mt-3 max-w-xl"><PreviewRunner attempt={previewAttempt} byId={byId} /></div>
      </Modal>
    </div>
  );
}

function PreviewRunner({ attempt, byId }: { attempt: AttemptPayload; byId: Map<string, QDraft> }) {
  const { t } = useI18n();
  const [res, setRes] = useState<AttemptResult | null>(null);
  const [k, setK] = useState(0);
  if (res) return (
    <Card className="space-y-3 p-5 text-center">
      <div className="text-4xl">{res.passed ? '🛂' : '🌱'}</div>
      <div className="text-2xl font-bold">{res.score_pct}% — {res.passed ? t('passed') : t('failed')}</div>
      <Button onClick={() => { setRes(null); setK(k + 1); }}>{t('try_again')}</Button>
    </Card>
  );
  return <ActivityPlayer key={k} attempt={attempt} stationCode="preview" onResult={setRes} preview={{
    grade: (qq, v) => { const d = byId.get(qq.id); return d ? gradeDraft(d, v) : false; },
    explanation: (qq): CheckedAnswer => { const d = byId.get(qq.id)!; return { is_correct: false, points: 0, feedback: {}, explanation: d.explanation }; },
  }} />;
}

// ---------------------------------------------------------------- question editor
function QuestionEditor({ draft, onClose, onSaved }: { draft: QDraft; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState<QDraft>(() => JSON.parse(JSON.stringify(draft)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const up = (patch: Partial<QDraft>) => setD((x) => ({ ...x, ...patch }));
  const cfg = d.config as Record<string, { id: string; label: Tr }[] | string>;
  const key = d.answer_key as Record<string, unknown>;

  // Structured editors map to config (public) + answer_key (secret)
  const pairs: [Tr, Tr][] = ((cfg.left as { id: string; label: Tr }[]) ?? []).map((l, i) => [l.label, ((cfg.right as { id: string; label: Tr }[]) ?? [])[i]?.label ?? {}]);
  const setPairs = (ps: [Tr, Tr][]) => up({ config: { ...d.config, left: ps.map((p, i) => ({ id: `l${i + 1}`, label: p[0] })), right: ps.map((p, i) => ({ id: `r${i + 1}`, label: p[1] })) },
    answer_key: { pairs: Object.fromEntries(ps.map((_, i) => [`l${i + 1}`, `r${i + 1}`])) } });
  const orderItems: Tr[] = ((cfg.items as { id: string; label: Tr }[]) ?? []).map((x) => x.label);
  const setOrder = (items: Tr[]) => up({ config: { ...d.config, items: items.map((label, i) => ({ id: `i${i + 1}`, label })) }, answer_key: { order: items.map((_, i) => `i${i + 1}`) } });
  const zones = (cfg.zones as { id: string; label: Tr }[]) ?? [];
  const ddItems = ((cfg.items as { id: string; label: Tr }[]) ?? []).map((x) => ({ ...x, zone: ((key.placement as Record<string, string>) ?? {})[x.id] ?? '' }));
  const setDD = (zs: { id: string; label: Tr }[], its: { id: string; label: Tr; zone: string }[]) => up({
    config: { ...d.config, zones: zs, items: its.map(({ id, label }) => ({ id, label })) }, answer_key: { placement: Object.fromEntries(its.filter((x) => x.zone).map((x) => [x.id, x.zone])) } });

  function validate(): string | null {
    if (!Object.values(d.prompt).some((x) => x?.trim())) return t('prompt');
    if ([...CHOICE, 'true_false'].includes(d.type) && d.options.filter((o) => o.is_correct).length !== 1) return t('correct_option');
    if (d.type === 'mini_game' && !d.options.some((o) => o.is_correct)) return t('correct_option');
    if (['short_text', 'word_puzzle'].includes(d.type) && !((key.accepted as string[]) ?? []).length) return t('accepted_answers');
    if (d.type === 'geography' && !((key.accepted_ids as string[]) ?? []).length) return t('map_answer');
    return null;
  }
  async function save() {
    const v = validate();
    if (v) { setErr(`${t('required')}: ${v}`); return; }
    setBusy(true); setErr('');
    try { await rpc('admin_save_question', { p: d }); onSaved(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }

  return (
    <Modal open wide onClose={onClose} title={`${t('question_type')}: ${t(`type_${d.type}` as never)}`} footer={<Button loading={busy} onClick={save}>{t('save')}</Button>}>
      <div className="space-y-4">
        <TrInput label={t('prompt')} value={d.prompt} onChange={(v) => up({ prompt: v })} multiline />
        <Field label={t('media_url')}><div className="flex gap-2"><Input dir="ltr" value={d.media_url ?? ''} onChange={(e) => up({ media_url: e.target.value || null })} />
          <UploadButton accept={d.type === 'audio_comprehension' ? 'audio/*' : d.type === 'video_comprehension' ? 'video/*' : 'image/*'} onUrl={(u) => up({ media_url: u })} /></div></Field>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t('points_label')}><Input type="number" min={0} value={d.points} onChange={(e) => up({ points: Number(e.target.value) })} /></Field>
          <Field label={t('question_time')}><Input type="number" min={5} value={d.time_limit_seconds ?? ''} onChange={(e) => up({ time_limit_seconds: e.target.value ? Number(e.target.value) : null })} /></Field>
          <div className="sm:col-span-2"><Toggle checked={d.is_mandatory} onChange={(v) => up({ is_mandatory: v, is_bonus: v ? false : d.is_bonus })} label={t('mandatory')} />
            <Toggle checked={d.is_bonus} onChange={(v) => up({ is_bonus: v, is_mandatory: v ? false : d.is_mandatory })} label={t('bonus')} /></div>
        </div>

        {/* Type-specific answer editors */}
        {([...CHOICE, 'true_false', 'mini_game'] as QuestionType[]).includes(d.type) && (
          <div className="space-y-2"><div className="label">{t('options')}</div>
            {d.options.map((o, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-navy-100 p-2">
                <label className="flex items-center gap-1 text-xs font-semibold">
                  <input type={d.type === 'mini_game' ? 'checkbox' : 'radio'} name="correct" checked={o.is_correct}
                    onChange={(e) => up({ options: d.options.map((x, j) => d.type === 'mini_game' ? (j === i ? { ...x, is_correct: e.target.checked } : x) : { ...x, is_correct: j === i }) })} />{t('correct_option')}
                </label>
                <TrRow value={o.label} onChange={(v) => up({ options: d.options.map((x, j) => (j === i ? { ...x, label: v } : x)) })} />
                {d.type !== 'true_false' && <>
                  <input className="input !min-h-[38px] w-40 !py-1.5 text-xs" dir="ltr" placeholder="image url" value={o.image_url ?? ''} onChange={(e) => up({ options: d.options.map((x, j) => (j === i ? { ...x, image_url: e.target.value } : x)) })} />
                  <button className="btn-ghost btn-sm !text-red-600" onClick={() => up({ options: d.options.filter((_, j) => j !== i) })} aria-label={t('delete')}>✕</button>
                </>}
              </div>
            ))}
            {d.type !== 'true_false' && <Button size="sm" variant="outline" onClick={() => up({ options: [...d.options, { label: {}, is_correct: false }] })}>＋ {t('add_option')}</Button>}
          </div>
        )}
        {['short_text', 'word_puzzle'].includes(d.type) && (<>
          {d.type === 'word_puzzle' && <Field label={t('scrambled_letters')}><Input dir="ltr" value={(cfg.scrambled as string) ?? ''} onChange={(e) => up({ config: { ...d.config, scrambled: e.target.value.toUpperCase() } })} placeholder="C E V I N E" /></Field>}
          <Field label={t('accepted_answers')}><Textarea rows={4} value={((key.accepted as string[]) ?? []).join('\n')} onChange={(e) => up({ answer_key: { accepted: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) } })} /></Field>
        </>)}
        {d.type === 'match_pairs' && (
          <div className="space-y-2"><div className="label">{t('pairs')}</div>
            {pairs.map((p, i) => (
              <div key={i} className="space-y-1 rounded-xl border border-navy-100 p-2">
                <TrRow value={p[0]} placeholder="A" onChange={(v) => setPairs(pairs.map((x, j) => (j === i ? [v, x[1]] : x)))} />
                <TrRow value={p[1]} placeholder="↔ B" onChange={(v) => setPairs(pairs.map((x, j) => (j === i ? [x[0], v] : x)))} />
                <button className="btn-ghost btn-sm !text-red-600" onClick={() => setPairs(pairs.filter((_, j) => j !== i))}>✕ {t('delete')}</button>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setPairs([...pairs, [{}, {}]])}>＋ {t('add_pair')}</Button>
          </div>
        )}
        {d.type === 'ordering' && (
          <div className="space-y-2"><div className="label">{t('items')} — {t('order_instructions')}</div>
            {orderItems.map((it, i) => (
              <div key={i} className="flex items-center gap-2"><span className="w-6 text-center font-bold">{i + 1}</span>
                <TrRow value={it} onChange={(v) => setOrder(orderItems.map((x, j) => (j === i ? v : x)))} />
                <button className="btn-ghost btn-sm !text-red-600" onClick={() => setOrder(orderItems.filter((_, j) => j !== i))}>✕</button></div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setOrder([...orderItems, {}])}>＋ {t('add_item')}</Button>
          </div>
        )}
        {d.type === 'drag_drop' && (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><div className="label">{t('zones')}</div>
              {zones.map((z, i) => (
                <div key={z.id} className="flex items-center gap-2"><TrRow value={z.label} onChange={(v) => setDD(zones.map((x, j) => (j === i ? { ...x, label: v } : x)), ddItems)} />
                  <button className="btn-ghost btn-sm !text-red-600" onClick={() => setDD(zones.filter((_, j) => j !== i), ddItems.map((x) => (x.zone === z.id ? { ...x, zone: '' } : x)))}>✕</button></div>
              ))}
              <Button size="sm" variant="outline" onClick={() => setDD([...zones, { id: `z${Date.now().toString(36)}`, label: {} }], ddItems)}>＋ {t('add_zone')}</Button>
            </div>
            <div className="space-y-2"><div className="label">{t('items')}</div>
              {ddItems.map((it, i) => (
                <div key={it.id} className="space-y-1 rounded-xl border border-navy-100 p-2">
                  <TrRow value={it.label} onChange={(v) => setDD(zones, ddItems.map((x, j) => (j === i ? { ...x, label: v } : x)))} />
                  <div className="flex gap-2"><Select className="!min-h-[36px] !py-1 text-sm" value={it.zone} onChange={(e) => setDD(zones, ddItems.map((x, j) => (j === i ? { ...x, zone: e.target.value } : x)))}>
                    <option value="">{t('correct_zone')}…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.label.en || z.label.ar || z.label.he || z.id}</option>)}</Select>
                    <button className="btn-ghost btn-sm !text-red-600" onClick={() => setDD(zones, ddItems.filter((_, j) => j !== i))}>✕</button></div>
                </div>
              ))}
              <Button size="sm" variant="outline" onClick={() => setDD(zones, [...ddItems, { id: `d${Date.now().toString(36)}`, label: {}, zone: '' }])}>＋ {t('add_item')}</Button>
            </div>
          </div>
        )}
        {d.type === 'geography' && (
          <div><div className="label">{t('map_answer')}: <span className="font-mono">{((key.accepted_ids as string[]) ?? []).join(', ')}</span></div>
            <div className="overflow-hidden rounded-xl ring-1 ring-navy-100"><WorldMap pickAny selected={((key.accepted_ids as string[]) ?? [])[0] ?? null} onSelect={(id) => up({ answer_key: { accepted_ids: [id] } })} /></div></div>
        )}

        <details className="rounded-xl border border-navy-100 p-3"><summary className="cursor-pointer font-semibold">💬 {t('hint')} / {t('explanation')}</summary>
          <div className="mt-3 space-y-3">
            <TrInput label={t('hint')} value={d.hint} onChange={(v) => up({ hint: v })} />
            <TrInput label={t('feedback_correct')} value={d.correct_feedback} onChange={(v) => up({ correct_feedback: v })} />
            <TrInput label={t('feedback_incorrect')} value={d.incorrect_feedback} onChange={(v) => up({ incorrect_feedback: v })} />
            <TrInput label={t('explanation')} value={d.explanation} onChange={(v) => up({ explanation: v })} multiline />
          </div>
        </details>
        <ErrorBox>{err}</ErrorBox>
      </div>
    </Modal>
  );
}

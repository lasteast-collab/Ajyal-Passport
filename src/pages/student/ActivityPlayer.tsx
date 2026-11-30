import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { usePrefs } from '../../lib/prefs';
import { rpc, errorText, isNetworkError } from '../../lib/api';
import { playChime } from '../../lib/sound';
import { clearLocalAnswers, loadLocalAnswers, removePending, saveLocalAnswers, submissionIdFor, upsertPending, useOnline } from '../../lib/offline';
import type { AnswerResponse, AttemptPayload, AttemptResult, CheckedAnswer, QuestionPayload } from '../../lib/types';
import { QuestionView, isAnswered } from '../../questions/QuestionView';
import { Button, ErrorBox, InfoBox, Modal, ProgressBar, cx } from '../../components/ui';

type Props = {
  attempt: AttemptPayload;
  stationCode: string;
  onResult: (r: AttemptResult) => void;
  /** Preview mode for administrators: grade locally, never call the server. */
  preview?: { grade: (q: QuestionPayload, v: AnswerResponse) => boolean; explanation: (q: QuestionPayload) => CheckedAnswer };
};

function useCountdown(deadline: string | null, serverNow: string) {
  const offset = useMemo(() => new Date(serverNow).getTime() - Date.now(), [serverNow]);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!deadline) return;
    const end = new Date(deadline).getTime();
    const tick = () => setLeft(Math.max(0, Math.round((end - (Date.now() + offset)) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [deadline, offset]);
  return left;
}

export function ActivityPlayer({ attempt, stationCode, onResult, preview }: Props) {
  const { t, tr } = useI18n();
  const { prefs } = usePrefs();
  const online = useOnline();
  const qs = attempt.questions;
  const [answers, setAnswers] = useState<Record<string, AnswerResponse>>(() => ({
    ...loadLocalAnswers(attempt.attempt_id),
    ...Object.fromEntries(Object.entries(attempt.answered).filter(([, a]) => a.response).map(([k, a]) => [k, a.response!])),
  }));
  const [checked, setChecked] = useState<Record<string, CheckedAnswer>>(attempt.answered ?? {});
  const [idx, setIdx] = useState(() => Math.max(0, qs.findIndex((q) => !attempt.answered?.[q.id])));
  const [showHint, setShowHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const left = useCountdown(attempt.deadline_at, attempt.server_now);
  const submitted = useRef(false);

  const immediate = attempt.feedback_mode === 'immediate';
  const q = qs[Math.min(idx, qs.length - 1)];
  const locked = !!checked[q.id];
  const unanswered = qs.filter((x) => !isAnswered(x, answers[x.id]) && !checked[x.id]);
  const mandatoryMissing = unanswered.filter((x) => x.is_mandatory);

  useEffect(() => { if (!preview) saveLocalAnswers(attempt.attempt_id, answers); }, [answers, attempt.attempt_id, preview]);
  useEffect(() => setShowHint(false), [idx]);

  const go = (d: 1 | -1) => {
    setIdx((i) => Math.min(qs.length - 1, Math.max(0, i + d)));
    window.scrollTo({ top: 0, behavior: prefs.reduceMotion ? 'auto' : 'smooth' });
  };

  async function check() {
    const v = answers[q.id];
    if (!isAnswered(q, v)) return;
    setBusy(true); setErr('');
    try {
      let r: CheckedAnswer;
      if (preview) r = { ...preview.explanation(q), is_correct: preview.grade(q, v) };
      else r = await rpc<CheckedAnswer>('check_answer', { p_attempt_id: attempt.attempt_id, p_question_id: q.id, p_response: v });
      setChecked((c) => ({ ...c, [q.id]: r }));
      if (prefs.sound) playChime(r.is_correct);
    } catch (e) {
      // Offline: keep the answer locally; it will be graded on submission.
      if (isNetworkError(e)) { if (idx < qs.length - 1) go(1); }
      else setErr(errorText(e, t));
    } finally { setBusy(false); }
  }

  const submit = useCallback(async () => {
    if (submitted.current) return;
    setConfirm(false); setBusy(true); setErr('');
    if (preview) {
      const details = qs.map((x) => ({ ...preview.explanation(x), question_id: x.id, answered: isAnswered(x, answers[x.id]), is_correct: !!answers[x.id] && preview.grade(x, answers[x.id]), points: 0, is_bonus: x.is_bonus }));
      const max = qs.filter((x) => !x.is_bonus).reduce((s, x) => s + x.points, 0);
      const got = qs.filter((x, i) => !x.is_bonus && details[i].is_correct).reduce((s, x) => s + x.points, 0);
      const pct = max ? Math.round((got * 100) / max) : 100;
      onResult({ attempt_id: 'preview', status: 'submitted', passed: pct >= attempt.passing_score && mandatoryMissing.length === 0, fail_reason: pct >= attempt.passing_score ? (mandatoryMissing.length ? 'mandatory_missing' : null) : 'below_passing_score',
        score_points: got, max_points: max, bonus_points: 0, score_pct: pct, passing_score: attempt.passing_score, details, stamp: null, new_stamp: false, new_achievements: [], progress: { stamps: 0, required: 0 }, attempts_left: null });
      setBusy(false);
      return;
    }
    const clientId = submissionIdFor(attempt.attempt_id);
    try {
      const r = await rpc<AttemptResult>('submit_attempt', { p_attempt_id: attempt.attempt_id, p_answers: answers, p_client_submission_id: clientId });
      submitted.current = true;
      removePending(attempt.attempt_id);
      clearLocalAnswers(attempt.attempt_id);
      onResult(r);
    } catch (e) {
      if (isNetworkError(e)) {
        upsertPending({ attemptId: attempt.attempt_id, stationCode, clientSubmissionId: clientId, answers, queuedAt: Date.now() });
        setPending(true);
      } else setErr(errorText(e, t));
    } finally { setBusy(false); }
  }, [answers, attempt, onResult, preview, qs, stationCode, t, mandatoryMissing.length]);

  // Auto-retry a pending submission as soon as the connection returns.
  useEffect(() => { if (online && pending) void submit(); }, [online, pending, submit]);
  // Time is up: submit what we have (the server enforces the deadline anyway).
  useEffect(() => { if (left === 0 && !submitted.current && !pending) void submit(); }, [left, pending, submit]);

  if (pending) {
    return (
      <div className="card space-y-4 p-6 text-center">
        <div className="text-5xl" aria-hidden>📡</div>
        <h2 className="text-lg font-bold">{t('waiting_for_server')}</h2>
        <InfoBox tone="warn">{t('pending_submission')}</InfoBox>
        <p className="text-sm text-slate-500">{t('answer_saved_locally')}</p>
        <Button onClick={() => void submit()} loading={busy} disabled={!online}>{t('send_now')}</Button>
        <ErrorBox>{err}</ErrorBox>
      </div>
    );
  }

  const ck = checked[q.id];
  const answeredCount = qs.length - unanswered.length;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold text-navy-700">{t('question_x_of_y', { x: idx + 1, y: qs.length })}</span>
        {left !== null && (
          <span className={cx('chip text-sm', left < 30 ? 'bg-red-100 text-red-700' : 'bg-navy-100 text-navy-700')} role="timer" aria-label={t('time_left')}>
            ⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </span>
        )}
      </div>
      <ProgressBar value={(answeredCount / qs.length) * 100} />
      <div className="flex gap-1.5" aria-hidden>
        {qs.map((x, i) => (
          <button key={x.id} tabIndex={-1} onClick={() => !immediate && setIdx(i)}
            className={cx('h-2 flex-1 rounded-full', i === idx ? 'bg-navy-800' : checked[x.id] ? (checked[x.id].is_correct ? 'bg-emerald-400' : 'bg-red-300') : isAnswered(x, answers[x.id]) ? 'bg-turq-300' : 'bg-navy-100')} />
        ))}
      </div>

      <div key={q.id} className="card anim-page-in space-y-4 p-5">
        <div className="flex flex-wrap gap-2">
          {q.is_mandatory && <span className="chip bg-red-50 text-red-700">★ {t('mandatory')}</span>}
          {q.is_bonus && <span className="chip bg-gold-100 text-gold-800">✨ {t('bonus')}</span>}
          <span className="chip bg-navy-50 text-navy-600">{q.points} {t('points')}</span>
        </div>
        <h2 className="text-xl font-bold leading-snug text-navy-900">{tr(q.prompt)}</h2>
        <QuestionView q={q} value={answers[q.id]} onChange={(v) => !locked && setAnswers((a) => ({ ...a, [q.id]: v }))} disabled={locked || busy} />

        {attempt.hints_enabled && tr(q.hint) && !ck && (
          showHint ? <InfoBox tone="warn">💡 <b>{t('hint')}:</b> {tr(q.hint)}</InfoBox>
            : <button className="text-sm font-medium text-gold-700 underline-offset-4 hover:underline" onClick={() => setShowHint(true)}>💡 {t('show_hint')}</button>
        )}

        {ck && (
          <div className={cx('anim-pop rounded-2xl p-4', ck.is_correct ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')} role="status">
            <div className="text-lg font-bold">{ck.is_correct ? `🎉 ${t('correct')}` : `🌱 ${t('incorrect')}`}</div>
            {tr(ck.feedback) && <p className="mt-1">{tr(ck.feedback)}</p>}
            {tr(ck.explanation) && <p className="mt-2 text-sm opacity-90"><b>{t('explanation')}</b> {tr(ck.explanation)}</p>}
          </div>
        )}
        <ErrorBox>{err}</ErrorBox>
      </div>

      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" onClick={() => go(-1)} disabled={idx === 0 || busy}>{t('previous')}</Button>
        {immediate && !ck && isAnswered(q, answers[q.id]) ? (
          <Button variant="turq" onClick={check} loading={busy}>{t('check_answer')}</Button>
        ) : idx < qs.length - 1 ? (
          <Button onClick={() => go(1)} disabled={busy}>{t('next')}</Button>
        ) : (
          <Button variant="gold" onClick={() => (unanswered.length ? setConfirm(true) : void submit())} loading={busy}>{t('submit_activity')}</Button>
        )}
      </div>
      {!online && <p className="text-center text-xs text-slate-500">💾 {t('answer_saved_locally')}</p>}

      <Modal open={confirm} onClose={() => setConfirm(false)} title={t('confirm_submit')}
        footer={<><Button variant="outline" onClick={() => setConfirm(false)}>{t('back')}</Button><Button variant="gold" onClick={() => void submit()}>{t('submit_activity')}</Button></>}>
        <InfoBox tone="warn">{t('unanswered_warning', { n: unanswered.length })}</InfoBox>
      </Modal>
    </div>
  );
}

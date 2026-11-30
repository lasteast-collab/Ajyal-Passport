import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { rpc, errorText, ApiError } from '../../lib/api';
import type { AttemptPayload, AttemptResult, StationInfo } from '../../lib/types';
import { Flag } from '../../components/Brand';
import { PassportStamp } from '../../components/PassportStamp';
import { Celebration } from '../../components/Celebration';
import { Button, Card, ErrorBox, InfoBox, Modal, PageLoader } from '../../components/ui';
import { ActivityPlayer } from './ActivityPlayer';

type Phase = 'intro' | 'activity' | 'result';

export default function Station() {
  const { code = '' } = useParams();
  const { t, tr, lang } = useI18n();
  const { profile } = useAuth();
  const nav = useNavigate();
  const [info, setInfo] = useState<StationInfo | null>(null);
  const [err, setErr] = useState<string>('');
  const [errCode, setErrCode] = useState<string>('');
  const [phase, setPhase] = useState<Phase>('intro');
  const [attempt, setAttempt] = useState<AttemptPayload | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [showReview, setShowReview] = useState(false);

  async function load() {
    setErr(''); setErrCode('');
    try { setInfo(await rpc<StationInfo>('resolve_station', { p_code: code })); }
    catch (e) { setErr(errorText(e, t)); if (e instanceof ApiError) setErrCode(e.code); }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [code]);

  async function start() {
    setBusy(true); setErr('');
    try {
      setAttempt(await rpc<AttemptPayload>('start_attempt', { p_code: code }));
      setPhase('activity');
      window.scrollTo({ top: 0 });
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }

  if (!info && !err) return <PageLoader />;
  if (!info) {
    return (
      <Card className="space-y-4 p-6 text-center">
        <div className="text-5xl" aria-hidden>{errCode === 'invalid_code' ? '🔍' : '🚧'}</div>
        <ErrorBox>{err}</ErrorBox>
        <div className="flex justify-center gap-2"><Button variant="outline" onClick={() => void load()}>{t('retry')}</Button><Link to="/s/scan" className="btn-turq">📷 {t('nav_scan')}</Link></div>
      </Card>
    );
  }

  const c = info.country;
  const name = c.tr[lang]?.name ?? c.tr.en?.name ?? c.iso2;
  const ctr = c.tr[lang] ?? c.tr.en;
  const holder = profile ? `${profile.first_name} ${profile.last_name}`.trim() : '';

  if (phase === 'result' && result) {
    if (result.passed && result.stamp && result.new_stamp) {
      return <Celebration result={result} holder={holder} onPassport={() => nav('/s/passport?page=stamps')} onScanNext={() => nav('/s/scan')} />;
    }
    const canRetry = !result.passed && result.attempts_left !== 0;
    return (
      <div className="space-y-4">
        <Card className="space-y-4 p-6 text-center">
          {result.passed ? (
            <>
              <div className="text-5xl" aria-hidden>🌟</div>
              <h2 className="text-2xl font-bold">{t('final_score')}: {result.score_pct}%</h2>
              {result.stamp && <div className="passport-page mx-auto flex h-64 w-64 items-center justify-center rounded-3xl"><PassportStamp stamp={result.stamp} holder={holder} size={200} /></div>}
            </>
          ) : (
            <>
              <div className="text-5xl" aria-hidden>🌱</div>
              <h2 className="text-2xl font-bold text-navy-900">{t('not_passed_title')}</h2>
              <p className="text-slate-600">
                {result.fail_reason === 'mandatory_missing' ? t('mandatory_missing_body')
                  : result.fail_reason === 'time_expired' ? t('time_expired_body')
                  : t('not_passed_body', { pass: result.passing_score, score: result.score_pct })}
              </p>
              {result.attempts_left !== null && <p className="text-sm font-semibold text-navy-700">{t('attempts_left', { n: result.attempts_left })}</p>}
            </>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            {canRetry && <Button variant="turq" loading={busy} onClick={() => { setResult(null); void start(); }}>🔁 {t('try_again')}</Button>}
            <Button variant="outline" onClick={() => setShowReview(true)}>{t('review_answers')}</Button>
            <Link to="/s/passport" className="btn-ghost">{t('back_to_passport')}</Link>
          </div>
          <ErrorBox>{err}</ErrorBox>
        </Card>
        <Modal open={showReview} onClose={() => setShowReview(false)} title={t('review_answers')}>
          <ol className="space-y-3">
            {result.details.map((d, i) => {
              const q = attempt?.questions.find((x) => x.id === d.question_id);
              return (
                <li key={d.question_id} className="rounded-xl border border-navy-100 p-3">
                  <div className="flex items-start gap-2"><span aria-hidden>{!d.answered ? '⚪' : d.is_correct ? '✅' : '❌'}</span><span className="font-medium">{i + 1}. {tr(q?.prompt)}</span></div>
                  {tr(d.explanation) && <p className="mt-1 text-sm text-slate-600">💡 {tr(d.explanation)}</p>}
                </li>
              );
            })}
          </ol>
        </Modal>
      </div>
    );
  }

  if (phase === 'activity' && attempt) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3"><Flag iso2={c.iso2} className="h-8 w-11" title={name} /><div><div className="text-xs text-slate-500">{tr(info.activity.title) || t('activity')}</div><div className="font-bold">{name}</div></div></div>
        <ActivityPlayer attempt={attempt} stationCode={code} onResult={(r) => { setResult(r); setPhase('result'); window.scrollTo({ top: 0 }); }} />
      </div>
    );
  }

  // Introduction
  const a = info.activity;
  const maxAttempts = a.max_attempts;
  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-3xl text-white shadow-passport" style={{ background: `linear-gradient(135deg, ${c.stamp_color}, #0a1636)` }}>
        <div className="guilloche absolute inset-0 opacity-40" />
        <div className="relative space-y-3 p-6">
          <div className="flex items-center gap-3">
            <Flag iso2={c.iso2} className="h-12 w-16 ring-2 ring-white/50" title={name} />
            <span className="text-4xl" aria-hidden>{c.stamp_motif}</span>
          </div>
          <h1 className="text-3xl font-bold">{tr(info.station.welcome) || t('welcome_to', { country: name })}</h1>
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="chip bg-white/15 text-white">🏛 {t('capital')}: {ctr?.capital}</span>
            <span className="chip bg-white/15 text-white">🌐 {t(`continent_${c.continent}` as never)}</span>
            {tr(info.station.location_hint) && <span className="chip bg-white/15 text-white">📍 {tr(info.station.location_hint)}</span>}
          </div>
        </div>
      </div>

      {info.state === 'completed' && info.stamp && (
        <Card className="space-y-3 p-5 text-center">
          <InfoBox tone="success">✅ {t('already_stamped')}</InfoBox>
          <div className="passport-page mx-auto flex h-64 w-64 items-center justify-center rounded-3xl"><PassportStamp stamp={info.stamp} holder={holder} size={200} /></div>
        </Card>
      )}
      {info.state === 'locked_order' && <InfoBox tone="warn">🔒 {t('locked_order_msg')}</InfoBox>}
      {info.state === 'no_attempts_left' && <InfoBox tone="warn">{t('no_attempts_msg')}</InfoBox>}

      <Card className="space-y-4 p-5">
        <h2 className="text-lg font-bold">{tr(a.title) || name}</h2>
        {(tr(a.intro) || ctr?.intro) && <p className="leading-relaxed text-navy-800">{tr(a.intro) || ctr?.intro}</p>}
        {a.audio_url && <div><div className="label">🎧 {t('listen_intro')}</div><audio controls preload="none" src={a.audio_url} className="w-full" /></div>}
        {a.image_urls?.length > 0 && <div className="grid grid-cols-2 gap-2">{a.image_urls.map((u) => <img key={u} src={u} alt="" className="h-32 w-full rounded-xl object-cover" />)}</div>}
        {a.video_url && <video controls preload="metadata" playsInline src={a.video_url} className="w-full rounded-xl" />}
        {(ctr?.facts?.length ?? 0) > 0 && (
          <div className="rounded-2xl bg-gold-50 p-4">
            <div className="mb-2 font-semibold text-gold-800">💡 {t('facts')}</div>
            <ul className="list-inside list-disc space-y-1 text-sm text-navy-800">{ctr!.facts.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
        {tr(a.instructions) && <InfoBox>📝 {tr(a.instructions)}</InfoBox>}
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="chip bg-navy-50 text-navy-700">❓ {t('questions_count', { n: a.question_count })}</span>
          <span className="chip bg-navy-50 text-navy-700">🎯 {t('passing_score', { n: a.passing_score })}</span>
          {a.time_limit_seconds && <span className="chip bg-navy-50 text-navy-700">⏱ {t('time_limit', { n: Math.ceil(a.time_limit_seconds / 60) })}</span>}
          {maxAttempts && <span className="chip bg-navy-50 text-navy-700">🔁 {t('attempts_left_n', { used: a.attempts_used, max: maxAttempts })}</span>}
        </div>
        <ErrorBox>{err}</ErrorBox>
        {(info.state === 'ready' || info.state === 'in_progress') && (
          <Button variant="gold" className="w-full text-lg" loading={busy} onClick={start}>
            {info.state === 'in_progress' ? `▶ ${t('resume_activity')}` : `🚀 ${t('start_activity')}`}
          </Button>
        )}
      </Card>
    </div>
  );
}

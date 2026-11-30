import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { rpc, errorText } from '../../lib/api';
import type { Country } from '../../lib/types';
import { AppMark, Flag } from '../../components/Brand';
import { LanguageSwitcher } from '../../components/Shell';
import { Button, Card, ErrorBox, Input } from '../../components/ui';

type V = { valid: boolean; awarded_at?: string; score_pct?: number; event?: Record<string, string>; country?: Country; passport?: string; stamp_type?: string };

export default function Verify() {
  const { code: initial } = useParams();
  const { t, tr, fmtDate, lang } = useI18n();
  const [code, setCode] = useState(initial ?? '');
  const [res, setRes] = useState<V | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function check(c = code) {
    if (!c.trim()) return;
    setBusy(true); setErr('');
    try { setRes(await rpc<V>('verify_stamp', { p_code: c })); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }
  useEffect(() => { if (initial) void check(initial); /* eslint-disable-next-line */ }, [initial]);
  return (
    <div className="passport-cover flex min-h-screen flex-col items-center px-4 py-10">
      <div className="mb-6 flex w-full max-w-md items-center justify-between"><Link to="/"><AppMark size={44} /></Link><LanguageSwitcher light /></div>
      <Card className="w-full max-w-md space-y-4 p-6">
        <h1 className="text-xl font-bold">{t('verify_title')}</h1>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <Input dir="ltr" placeholder="AJ-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label={t('verify_code')} />
          <Button loading={busy}>{t('confirm')}</Button>
        </form>
        <ErrorBox>{err}</ErrorBox>
        {res && (res.valid && res.country ? (
          <div className="anim-pop rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="mb-2 font-semibold text-emerald-800">✅ {t('verify_valid')}</div>
            <div className="flex items-center gap-3"><Flag iso2={res.country.iso2} className="h-8 w-11" />
              <div><div className="font-bold">{res.country.tr[lang]?.name ?? res.country.tr.en?.name}</div>
                <div className="text-sm text-slate-600">{tr(res.event)} · {fmtDate(res.awarded_at!, true)} · {res.score_pct}%</div>
                <div className="font-mono text-xs text-slate-500">{t('passport_no')} {res.passport}</div></div>
            </div>
          </div>
        ) : <ErrorBox>{t('verify_invalid')}</ErrorBox>)}
      </Card>
    </div>
  );
}

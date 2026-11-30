import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { supabase, isConfigured } from '../../lib/supabase';
import { errorText } from '../../lib/api';
import { AppMark, SchoolLogo } from '../../components/Brand';
import { LanguageSwitcher, homeFor } from '../../components/Shell';
import { Button, ErrorBox, Field, Input } from '../../components/ui';

export default function Login() {
  const { t } = useI18n();
  const { signIn, profile } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const staff = params.get('staff') === '1';
  const next = params.get('next');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!isConfigured) return;
    supabase.from('app_settings').select('access_code_required').eq('id', 1).maybeSingle().then(({ data }) => setNeedCode(!!data?.access_code_required));
  }, []);
  useEffect(() => { if (profile) nav(next && next.startsWith('/') ? next : homeFor(profile.role), { replace: true }); }, [profile, next, nav]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await signIn(username, password, code);
      if (r === 'bad_credentials') setErr(t('login_failed'));
      else if (r === 'bad_access_code') setErr(t('access_code_wrong'));
      else if (r === 'inactive') setErr(t('account_inactive'));
    } catch (e2) { setErr(errorText(e2, t)); }
    finally { setBusy(false); }
  }

  return (
    <div className="passport-cover flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-4"><LanguageSwitcher light /></div>
      <form onSubmit={submit} className="anim-pop w-full max-w-sm rounded-[28px] bg-white p-6 shadow-passport">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <div className="flex items-center gap-2"><AppMark size={60} /><SchoolLogo className="h-14 w-14 ring-1 ring-navy-100" /></div>
          <h1 className="text-xl font-bold text-navy-900">{staff ? t('staff_login') : t('student_login')}</h1>
          <p className="text-sm text-slate-500">{t('login_hint')}</p>
        </div>
        <div className="space-y-3">
          <Field label={t('username')}><Input autoComplete="username" autoCapitalize="none" dir="ltr" required value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
          <Field label={t('password')}><Input type="password" autoComplete="current-password" dir="ltr" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {needCode && !staff && <Field label={t('access_code')}><Input dir="ltr" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>}
          <ErrorBox>{err}</ErrorBox>
          <Button type="submit" variant="turq" className="w-full text-lg" loading={busy}>{t('login')}</Button>
        </div>
        <div className="mt-4 flex justify-between text-sm">
          <Link to="/" className="text-navy-600 hover:underline">← {t('back')}</Link>
          <Link to={staff ? '/login' : '/login?staff=1'} className="text-turq-700 hover:underline">{staff ? t('student_login') : t('staff_login')}</Link>
        </div>
      </form>
    </div>
  );
}

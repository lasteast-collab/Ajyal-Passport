import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { backend, isConfigured } from '../../lib/backend';
import { errorText } from '../../lib/api';
import { AppMark } from '../../components/Brand';
import { LanguageSwitcher, homeFor } from '../../components/Shell';
import { Button, ErrorBox, Field, Input, cx } from '../../components/ui';

type ClassOpt = { id: string; name: string; grade: string | null };

/**
 * Sign-in page.
 *  - Students (default): type first + last name and pick their class — no password.
 *    The same name in the same class always opens the same passport.
 *  - Students with a printed card, teachers and admins: username + password.
 */
export default function Login() {
  const { t } = useI18n();
  const { signIn, studentSignIn, profile } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const staff = params.get('staff') === '1';
  const next = params.get('next');
  const [usePassword, setUsePassword] = useState(staff);
  const [selfOn, setSelfOn] = useState<boolean | null>(staff ? false : null);
  const [classes, setClasses] = useState<ClassOpt[]>([]);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [classId, setClassId] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { setUsePassword(staff); }, [staff]);
  useEffect(() => {
    if (!isConfigured) return;
    backend.auth.classes().then(({ data }) => {
      if (!data) { setSelfOn(false); return; }
      setSelfOn(data.enabled);
      setClasses(data.classes);
      setNeedCode(data.access_code_required);
    }).catch(() => setSelfOn(false));
    backend.from('app_settings').select('access_code_required').eq('id', 1).maybeSingle().then(({ data }) => setNeedCode(!!data?.access_code_required));
  }, []);
  useEffect(() => { if (profile) nav(next && next.startsWith('/') ? next : homeFor(profile.role), { replace: true }); }, [profile, next, nav]);

  const passwordMode = staff || usePassword || selfOn === false;
  const groups: [string, ClassOpt[]][] = [];
  for (const c of classes) {
    const g = c.grade ?? '';
    const last = groups[groups.length - 1];
    if (last && last[0] === g) last[1].push(c); else groups.push([g, [c]]);
  }

  async function submitPassword(e: FormEvent) {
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

  async function submitName(e: FormEvent) {
    e.preventDefault();
    if (!classId) { setErr(t('err_class_required')); return; }
    setBusy(true); setErr('');
    try {
      const r = await studentSignIn(first, last, classId, code);
      if (r === 'bad_access_code') setErr(t('access_code_wrong'));
      else if (r === 'inactive') setErr(t('account_inactive'));
    } catch (e2) { setErr(errorText(e2, t)); }
    finally { setBusy(false); }
  }

  return (
    <div className="passport-cover flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-4"><LanguageSwitcher light /></div>
      <div className="anim-pop w-full max-w-md rounded-[28px] bg-white p-6 shadow-passport">
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <AppMark size={128} />
          <h1 className="text-xl font-bold text-navy-900">{staff ? t('staff_login') : t('student_login')}</h1>
          <p className="text-sm text-slate-500">{passwordMode ? t('login_hint') : t('self_signin_hint')}</p>
        </div>

        {selfOn === null && !staff ? (
          <div className="flex justify-center py-8"><span className="h-8 w-8 animate-spin rounded-full border-4 border-turq-200 border-t-turq-600" aria-label={t('loading')} /></div>
        ) : passwordMode ? (
          <form onSubmit={submitPassword} className="space-y-3">
            <Field label={t('username')}><Input autoComplete="username" autoCapitalize="none" dir="ltr" required value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
            <Field label={t('password')}><Input type="password" autoComplete="current-password" dir="ltr" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            {needCode && !staff && <Field label={t('access_code')}><Input dir="ltr" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>}
            <ErrorBox>{err}</ErrorBox>
            <Button type="submit" variant="turq" className="w-full text-lg" loading={busy}>{t('login')}</Button>
            {!staff && selfOn && (
              <button type="button" className="w-full text-center text-sm text-turq-700 hover:underline" onClick={() => { setUsePassword(false); setErr(''); }}>{t('sign_in_with_name')}</button>
            )}
          </form>
        ) : (
          <form onSubmit={submitName} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('first_name')}><Input autoComplete="given-name" required minLength={2} maxLength={40} value={first} onChange={(e) => setFirst(e.target.value)} className="text-lg" /></Field>
              <Field label={t('last_name')}><Input autoComplete="family-name" required minLength={2} maxLength={40} value={last} onChange={(e) => setLast(e.target.value)} className="text-lg" /></Field>
            </div>
            <Field label={t('choose_class')}>
              {classes.length === 0 ? (
                <p className="rounded-xl bg-gold-50 p-3 text-sm text-gold-800">{t('no_classes_yet')}</p>
              ) : (
                <div className="relative">
                  <select value={classId} required onChange={(e) => { setClassId(e.target.value); setErr(''); }}
                    className={cx('w-full appearance-none rounded-2xl border-2 bg-white py-3.5 pe-12 ps-4 text-lg font-semibold transition focus:border-turq-500 focus:outline-none focus:ring-4 focus:ring-turq-100',
                      classId ? 'border-turq-500 text-turq-800' : 'border-navy-100 text-navy-500')}>
                    <option value="" disabled>🏫 {t('select_class')}</option>
                    {groups.map(([grade, list]) => (
                      <optgroup key={grade} label={grade ? `${t('grade')} ${grade}` : t('classes')}>
                        {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                  <span aria-hidden className="pointer-events-none absolute inset-y-0 end-4 flex items-center text-xl text-navy-400">▾</span>
                </div>
              )}
            </Field>
            {needCode && <Field label={t('access_code')}><Input dir="ltr" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>}
            <ErrorBox>{err}</ErrorBox>
            <Button type="submit" variant="turq" className="w-full text-lg" loading={busy} disabled={classes.length === 0}>🧳 {t('start_journey')}</Button>
            <button type="button" className="w-full text-center text-sm text-navy-600 hover:underline" onClick={() => { setUsePassword(true); setErr(''); }}>{t('have_password')}</button>
          </form>
        )}

        <div className="mt-4 flex justify-between text-sm">
          <Link to="/" className="text-navy-600 hover:underline">← {t('back')}</Link>
          <Link to={staff ? '/login' : '/login?staff=1'} className="text-turq-700 hover:underline">{staff ? t('student_login') : t('staff_login')}</Link>
        </div>
      </div>
    </div>
  );
}

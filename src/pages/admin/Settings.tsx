import { useEffect, useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { supabase } from '../../lib/supabase';
import { rpc, errorText } from '../../lib/api';
import { q } from '../../lib/hooks';
import { invalidateBranding } from '../../components/Brand';
import { PageHeader } from '../../components/Shell';
import { Button, Card, ErrorBox, Field, InfoBox, Input, PageLoader, Select, Toggle, TrInput } from '../../components/ui';
import { uploadMedia } from './ActivityBuilder';

type S = { school_name: Record<string, string>; default_language: 'en' | 'ar' | 'he'; school_logo_url: string | null; event_logo_url: string | null; access_code_required: boolean };

export default function Settings() {
  const { t } = useI18n();
  const [s, setS] = useState<S | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  useEffect(() => { supabase.from('app_settings').select('school_name, default_language, school_logo_url, event_logo_url, access_code_required').eq('id', 1).single().then(({ data }) => setS(data as S)); }, []);
  if (!s) return <PageLoader />;
  async function save() {
    setBusy(true); setErr(''); setOk('');
    try {
      const { access_code_required: _a, ...rest } = s!; void _a;
      await q(supabase.from('app_settings').update(rest).eq('id', 1) as never);
      await rpc('admin_set_access_code', { p_required: s!.access_code_required, p_code: code || null });
      invalidateBranding(); setCode(''); setOk(t('saved'));
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }
  const Logo = ({ k, label }: { k: 'school_logo_url' | 'event_logo_url'; label: string }) => (
    <Field label={label}>
      <div className="flex items-center gap-3">
        {s[k] && <img src={s[k]!} alt="" className="h-20 w-20 rounded-xl bg-white object-contain ring-1 ring-navy-100" />}
        <div className="flex-1 space-y-2">
          <Input dir="ltr" value={s[k] ?? ''} onChange={(e) => setS({ ...s, [k]: e.target.value || null })} />
          <label className="btn-outline btn-sm cursor-pointer">⬆ {t('upload')}<input type="file" accept="image/*" className="sr-only" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            try { const url = await uploadMedia(f, 'branding'); setS((x) => (x ? { ...x, [k]: url } : x)); } catch (er) { setErr((er as Error).message); }
          }} /></label>
        </div>
      </div>
    </Field>
  );
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title={t('app_settings')} actions={<Button loading={busy} onClick={save}>{t('save')}</Button>} />
      {ok && <InfoBox tone="success">✓ {ok}</InfoBox>}
      <ErrorBox>{err}</ErrorBox>
      <Card className="space-y-4 p-5">
        <h2 className="font-bold">🎨 {t('branding')}</h2>
        <InfoBox>{t('logo_note')}</InfoBox>
        <Logo k="school_logo_url" label={t('school_logo')} />
        <Logo k="event_logo_url" label={t('event_logo')} />
        <TrInput label={t('school_name')} value={s.school_name} onChange={(v) => setS({ ...s, school_name: v })} />
        <Field label={t('default_language')}><Select value={s.default_language} onChange={(e) => setS({ ...s, default_language: e.target.value as S['default_language'] })}>
          <option value="ar">العربية</option><option value="he">עברית</option><option value="en">English</option></Select></Field>
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-bold">🔐 {t('security')}</h2>
        <Toggle checked={s.access_code_required} onChange={(v) => setS({ ...s, access_code_required: v })} label={t('access_code_required')} />
        <Field label={t('set_access_code')}><Input dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" /></Field>
      </Card>
    </div>
  );
}

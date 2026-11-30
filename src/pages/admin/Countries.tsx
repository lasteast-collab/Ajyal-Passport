import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import type { Country } from '../../lib/types';
import { Flag } from '../../components/Brand';
import { PassportStamp } from '../../components/PassportStamp';
import { PageHeader } from '../../components/Shell';
import { Button, Card, ErrorBox, Field, Input, Modal, PageLoader, Select, Tabs, Textarea } from '../../components/ui';

type Row = Omit<Country, 'tr'> & { country_translations: { lang: 'en' | 'ar' | 'he'; name: string; capital: string; intro: string; facts: string[] }[] };
const CONTINENTS = ['africa', 'asia', 'europe', 'north_america', 'south_america', 'oceania'];
const SHAPES = ['circle', 'rect', 'oval', 'hexagon', 'triangle'];

export default function Countries() {
  const { t, lang } = useI18n();
  const list = useAsync(() => q<Row[]>(supabase.from('countries').select('*, country_translations(*)').order('iso2') as never));
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const [search, setSearch] = useState('');
  if (list.loading) return <PageLoader />;
  const nm = (r: Row) => r.country_translations.find((x) => x.lang === lang)?.name ?? r.country_translations.find((x) => x.lang === 'en')?.name ?? r.iso2;
  const rows = (list.data ?? []).filter((r) => `${nm(r)} ${r.iso2}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_countries')} actions={<><Input placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-48" /><Button variant="turq" onClick={() => setEdit('new')}>＋ {t('add_country')}</Button></>} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {rows.map((r) => (
          <button key={r.id} onClick={() => setEdit(r)} className="card flex flex-col items-center gap-2 p-4 text-center transition hover:shadow-md">
            <Flag iso2={r.iso2} className="h-10 w-14" /><div className="font-semibold">{nm(r)}</div>
            <div className="text-xs text-slate-500">{t(`continent_${r.continent}` as never)} · {r.stamp_motif}</div>
          </button>
        ))}
      </div>
      {edit && <CountryModal row={edit === 'new' ? null : edit} onClose={() => { setEdit(null); void list.reload(); }} />}
    </div>
  );
}

function CountryModal({ row, onClose }: { row: Row | null; onClose: () => void }) {
  const { t } = useI18n();
  const [c, setC] = useState({ iso2: row?.iso2 ?? '', iso_numeric: row?.iso_numeric ?? '', continent: row?.continent ?? 'europe', flag_emoji: row?.flag_emoji ?? '🏳️',
    stamp_color: row?.stamp_color ?? '#1f3a8a', stamp_shape: row?.stamp_shape ?? 'circle', stamp_motif: row?.stamp_motif ?? '✈️', lat: row?.lat ?? null, lng: row?.lng ?? null });
  const [tr, setTr] = useState(() => Object.fromEntries((['ar', 'he', 'en'] as const).map((l) => {
    const x = row?.country_translations.find((y) => y.lang === l);
    return [l, { name: x?.name ?? '', capital: x?.capital ?? '', intro: x?.intro ?? '', facts: (x?.facts ?? []).join('\n') }];
  })) as Record<'en' | 'ar' | 'he', { name: string; capital: string; intro: string; facts: string }>);
  const [tab, setTab] = useState<'en' | 'ar' | 'he'>('ar');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const preview = { id: 'preview', station_id: '', country_id: '', event_id: '', stamp_type: 'official' as const, verification_code: 'AJ-DEMO-0000', score_pct: 100, points: 100, awarded_at: new Date().toISOString(),
    country: { ...c, id: '', tr: { en: { ...tr.en, facts: [] }, ar: { ...tr.ar, facts: [] }, he: { ...tr.he, facts: [] } } } as Country };
  async function save() {
    setBusy(true); setErr('');
    try {
      const body = { ...c, iso2: c.iso2.toUpperCase() };
      const id = row?.id ?? (await q<{ id: string }>(supabase.from('countries').insert(body).select('id').single() as never)).id;
      if (row) await q(supabase.from('countries').update(body).eq('id', id) as never);
      await q(supabase.from('country_translations').upsert((['en', 'ar', 'he'] as const).map((l) => ({ country_id: id, lang: l, name: tr[l].name || tr.en.name || c.iso2, capital: tr[l].capital, intro: tr[l].intro, facts: tr[l].facts.split('\n').map((x) => x.trim()).filter(Boolean) }))) as never);
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof c) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setC({ ...c, [k]: e.target.value });
  return (
    <Modal open wide onClose={onClose} title={row ? tr.en.name || row.iso2 : t('add_country')} footer={<Button loading={busy} disabled={!c.iso2 || !c.iso_numeric} onClick={save}>{t('save')}</Button>}>
      <div className="grid gap-4 md:grid-cols-[1fr_240px]">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('iso2')}><Input dir="ltr" maxLength={2} value={c.iso2} onChange={set('iso2')} /></Field>
            <Field label={t('iso_numeric')}><Input dir="ltr" value={c.iso_numeric} onChange={set('iso_numeric')} placeholder="392" /></Field>
            <Field label={t('continent')}><Select value={c.continent} onChange={set('continent')}>{CONTINENTS.map((x) => <option key={x} value={x}>{t(`continent_${x}` as never)}</option>)}</Select></Field>
            <Field label={t('stamp_color')}><Input type="color" value={c.stamp_color} onChange={set('stamp_color')} className="h-11 p-1" /></Field>
            <Field label={t('stamp_shape')}><Select value={c.stamp_shape} onChange={set('stamp_shape')}>{SHAPES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label={t('stamp_motif')}><Input value={c.stamp_motif} onChange={set('stamp_motif')} maxLength={4} /></Field>
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'ar', label: 'العربية' }, { id: 'he', label: 'עברית' }, { id: 'en', label: 'English' }]} />
          <div className="space-y-3" dir={tab === 'en' ? 'ltr' : 'rtl'}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('name')}><Input value={tr[tab].name} onChange={(e) => setTr({ ...tr, [tab]: { ...tr[tab], name: e.target.value } })} /></Field>
              <Field label={t('capital')}><Input value={tr[tab].capital} onChange={(e) => setTr({ ...tr, [tab]: { ...tr[tab], capital: e.target.value } })} /></Field>
            </div>
            <Field label={t('intro')}><Textarea value={tr[tab].intro} onChange={(e) => setTr({ ...tr, [tab]: { ...tr[tab], intro: e.target.value } })} /></Field>
            <Field label={t('facts_one_per_line')}><Textarea rows={4} value={tr[tab].facts} onChange={(e) => setTr({ ...tr, [tab]: { ...tr[tab], facts: e.target.value } })} /></Field>
          </div>
        </div>
        <Card className="passport-page flex flex-col items-center justify-center gap-2 p-3">
          {c.iso2.length === 2 && <Flag iso2={c.iso2} className="h-8 w-11" />}
          <PassportStamp stamp={preview} holder="Layan Haddad" size={210} />
        </Card>
      </div>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}

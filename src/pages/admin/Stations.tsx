import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { useI18n, type Translatable } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import { rpc, errorText } from '../../lib/api';
import { downloadBlob, elementsToPdf } from '../../lib/export';
import { AppMark, Flag, SchoolLogo } from '../../components/Brand';
import { PageHeader } from '../../components/Shell';
import { Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageLoader, Select, Toggle, TrInput, cx } from '../../components/ui';
import { EventPicker, useSelectedEvent } from '../staff/common';

type Tr = { lang: string; name: string; intro: string };
type StationRow = { id: string; event_id: string; country_id: string; sort_order: number; is_active: boolean; is_bonus: boolean; location_hint: Translatable; welcome: Translatable;
  countries: { iso2: string; stamp_color: string; stamp_motif: string; country_translations: Tr[] };
  station_qr_tokens: { token: string; short_code: string; is_active: boolean }[]; activities: { id: string; status: string }[] | { id: string; status: string } | null };

export const scanUrl = (token: string) => `${window.location.origin}/scan/${token}`;
function useQr(token?: string) {
  const [src, setSrc] = useState('');
  useEffect(() => { if (token) QRCode.toDataURL(scanUrl(token), { margin: 1, width: 600, errorCorrectionLevel: 'M', color: { dark: '#0a1636', light: '#ffffff' } }).then(setSrc); else setSrc(''); }, [token]);
  return src;
}

function Poster({ s }: { s: StationRow }) {
  const { t } = useI18n();
  const tok = s.station_qr_tokens.find((x) => x.is_active);
  const qr = useQr(tok?.token);
  const tr = (l: string) => s.countries.country_translations.find((x) => x.lang === l)?.name ?? '';
  return (
    <div data-pdf-page className="flex h-[1123px] w-[794px] flex-col items-center justify-between bg-white p-12 text-center" style={{ borderTop: `28px solid ${s.countries.stamp_color}` }}>
      <div className="flex w-full items-center justify-between"><SchoolLogo className="h-20 w-20" /><div className="font-display text-xl tracking-[0.3em] text-navy-700">AJYAL PASSPORT</div><AppMark size={80} /></div>
      <div className="space-y-3">
        <Flag iso2={s.countries.iso2} className="mx-auto h-28 w-40" />
        <div className="text-6xl font-bold text-navy-900">{s.countries.stamp_motif} {tr('en')}</div>
        <div className="text-4xl font-bold text-navy-700" dir="rtl">{tr('ar')} · {tr('he')}</div>
      </div>
      {qr && <img src={qr} alt="" className="h-[400px] w-[400px]" />}
      <div className="space-y-2">
        <div className="text-2xl text-navy-700">📷 {t('scan_qr')}</div>
        <div className="text-lg text-slate-500">{t('manual_code')}: <span className="font-mono text-4xl font-bold tracking-[0.3em] text-navy-900">{tok?.short_code}</span></div>
      </div>
    </div>
  );
}

export default function Stations() {
  const { t, lang } = useI18n();
  const { events, eventId, setEventId } = useSelectedEvent();
  const list = useAsync(() => eventId ? q<StationRow[]>(supabase.from('stations').select('*, countries(iso2, stamp_color, stamp_motif, country_translations(lang, name, intro)), station_qr_tokens(token, short_code, is_active), activities(id, status)').eq('event_id', eventId).order('sort_order') as never) : Promise.resolve([]), [eventId]);
  const countries = useAsync(() => q<{ id: string; iso2: string; country_translations: Tr[] }[]>(supabase.from('countries').select('id, iso2, country_translations(lang, name)') as never));
  const [edit, setEdit] = useState<StationRow | 'new' | null>(null);
  const [posters, setPosters] = useState<StationRow[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const posterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!posters) return;
    (async () => {
      await new Promise((r) => setTimeout(r, 800));
      try { await elementsToPdf(Array.from(posterRef.current!.querySelectorAll('[data-pdf-page]')), posters.length > 1 ? 'ajyal-station-posters.pdf' : `ajyal-poster-${posters[0].countries.iso2}.pdf`); }
      finally { setPosters(null); setBusy(''); }
    })();
  }, [posters]);

  const cname = (s: StationRow) => s.countries.country_translations.find((x) => x.lang === lang)?.name ?? s.countries.iso2;
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key); setErr('');
    try { await fn(); await list.reload(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(''); }
  }
  if (!events.length || list.loading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_stations')} actions={<>
        <EventPicker events={events} value={eventId} onChange={setEventId} />
        <Button variant="outline" loading={busy === 'all'} disabled={!list.data?.length} onClick={() => { setBusy('all'); setPosters(list.data!.filter((s) => s.station_qr_tokens.some((x) => x.is_active))); }}>🖨 {t('download_all_posters')}</Button>
        <Button variant="turq" onClick={() => setEdit('new')}>＋ {t('add_station')}</Button></>} />
      <ErrorBox>{err}</ErrorBox>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.data?.map((s) => <StationCard key={s.id} s={s} name={cname(s)} busy={busy} onEdit={() => setEdit(s)}
          onRegenerate={() => confirm(t('regenerate_warning')) && run(`r${s.id}`, () => rpc('admin_regenerate_qr', { p_station_id: s.id }))}
          onToggleQr={(on) => run(`q${s.id}`, () => rpc('admin_set_qr_active', { p_station_id: s.id, p_active: on }))}
          onPoster={() => { setBusy(`p${s.id}`); setPosters([s]); }} />)}
      </div>
      {!list.data?.length && <EmptyState>{t('no_data')}</EmptyState>}
      {posters && <div ref={posterRef} className="pointer-events-none fixed -start-[10000px] top-0" aria-hidden>{posters.map((s) => <Poster key={s.id} s={s} />)}</div>}
      {edit && eventId && <StationModal row={edit === 'new' ? null : edit} eventId={eventId} countries={countries.data ?? []} used={(list.data ?? []).map((s) => s.country_id)} onClose={() => { setEdit(null); void list.reload(); }} />}
    </div>
  );
}

function StationCard({ s, name, busy, onEdit, onRegenerate, onToggleQr, onPoster }: { s: StationRow; name: string; busy: string; onEdit: () => void; onRegenerate: () => void; onToggleQr: (on: boolean) => void; onPoster: () => void }) {
  const { t } = useI18n();
  const tok = s.station_qr_tokens.find((x) => x.is_active);
  const qr = useQr(tok?.token);
  const act = Array.isArray(s.activities) ? s.activities[0] : s.activities;
  return (
    <Card className={cx('space-y-3 p-4', !s.is_active && 'opacity-60')}>
      <div className="flex items-center gap-3">
        <Flag iso2={s.countries.iso2} className="h-9 w-12" />
        <div className="min-w-0 flex-1"><div className="font-bold">#{s.sort_order} {name} {s.is_bonus && <span className="chip bg-gold-100 text-gold-800">{t('bonus')}</span>}</div>
          <div className="text-xs text-slate-500">{act?.status === 'published' ? `✅ ${t('published')}` : `📝 ${t('draft')}`}</div></div>
      </div>
      <div className="flex items-center gap-3">
        {qr ? <img src={qr} alt={t('qr_code')} className="h-32 w-32 rounded-lg ring-1 ring-navy-100" /> : <div className="flex h-32 w-32 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400">QR off</div>}
        <div className="space-y-1 text-sm">
          <div className="text-xs text-slate-500">{t('short_code')}</div>
          <div className="font-mono text-2xl font-bold tracking-widest">{tok?.short_code ?? '—'}</div>
          {tok && <button className="text-xs text-turq-700 hover:underline" onClick={() => navigator.clipboard.writeText(scanUrl(tok.token))}>🔗 {t('copy')}</button>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Link to={`/a/activities/${s.id}`} className="btn-turq btn-sm">✏️ {t('edit_activity')}</Link>
        <Button size="sm" variant="outline" onClick={onEdit}>{t('edit')}</Button>
        {tok && <Button size="sm" variant="outline" onClick={async () => { const b = await (await fetch(qr)).blob(); downloadBlob(b, `qr-${s.countries.iso2}.png`); }}>{t('download_png')}</Button>}
        {tok && <Button size="sm" variant="outline" loading={busy === `p${s.id}`} onClick={onPoster}>{t('download_poster')}</Button>}
        <Button size="sm" variant="ghost" loading={busy === `r${s.id}`} onClick={onRegenerate}>🔄 {t('regenerate_qr')}</Button>
        <Button size="sm" variant="ghost" loading={busy === `q${s.id}`} onClick={() => onToggleQr(!tok)}>{tok ? t('qr_disable') : t('qr_enable')}</Button>
      </div>
    </Card>
  );
}

function StationModal({ row, eventId, countries, used, onClose }: { row: StationRow | null; eventId: string; countries: { id: string; iso2: string; country_translations: Tr[] }[]; used: string[]; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState({ country_id: row?.country_id ?? '', sort_order: row?.sort_order ?? used.length + 1, is_active: row?.is_active ?? true, is_bonus: row?.is_bonus ?? false,
    location_hint: (row?.location_hint ?? {}) as Record<string, string>, welcome: (row?.welcome ?? {}) as Record<string, string> });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const avail = countries.filter((c) => !used.includes(c.id) || c.id === row?.country_id);
  return (
    <Modal open wide onClose={onClose} title={row ? t('edit') : t('add_station')} footer={<>
      {row && <Button variant="danger" onClick={async () => { if (!confirm(t('delete') + '?')) return; try { await q(supabase.from('stations').delete().eq('id', row.id) as never); onClose(); } catch (e) { setErr((e as Error).message); } }}>{t('delete')}</Button>}
      <Button loading={busy} disabled={!f.country_id} onClick={async () => {
        setBusy(true); setErr('');
        try {
          if (row) await q(supabase.from('stations').update(f).eq('id', row.id) as never);
          else await q(supabase.from('stations').insert({ ...f, event_id: eventId }) as never);
          onClose();
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{t('save')}</Button></>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('country')}><Select value={f.country_id} onChange={(e) => setF({ ...f, country_id: e.target.value })} disabled={!!row}>
            <option value="">—</option>{avail.map((c) => <option key={c.id} value={c.id}>{c.country_translations.find((x) => x.lang === lang)?.name ?? c.iso2}</option>)}</Select></Field>
          <Field label={t('sort_order')}><Input type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></Field>
        </div>
        <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label={t('active')} />
        <Toggle checked={f.is_bonus} onChange={(v) => setF({ ...f, is_bonus: v })} label={t('bonus_station')} />
        <TrInput label={t('location_hint')} value={f.location_hint} onChange={(v) => setF({ ...f, location_hint: v })} />
        <TrInput label={t('welcome_message')} value={f.welcome} onChange={(v) => setF({ ...f, welcome: v })} multiline />
      </div>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}

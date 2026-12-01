// Flight schedule for the departures board: one flight = one class going to one country station.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { backend } from '../../lib/backend';
import { rpc, errorText } from '../../lib/api';
import { PageHeader } from '../../components/Shell';
import { Flag } from '../../components/Brand';
import { Button, Card, ErrorBox, Field, InfoBox, Input, PageLoader, Select, Toggle } from '../../components/ui';
import { EventPicker, useSelectedEvent } from '../staff/common';

type Station = { id: string; countries: { iso2: string; country_translations: { lang: string; name: string }[] } };
type ClassRow = { id: string; name: string; grade: string | null };
type FlightRow = { id: string; station_id: string; class_id: string | null; flight_no: string; departs_at: string; duration_min: number; remark: string | null };

/** ISO time ↔ value for <input type="datetime-local"> in the device's time zone. */
const toLocal = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocal = (v: string) => new Date(v).toISOString();

export default function Flights() {
  const { t, lang } = useI18n();
  const { events, eventId, setEventId } = useSelectedEvent();
  const stations = useAsync(() => eventId ? q<Station[]>(backend.from('stations').select('id, countries(iso2, country_translations(lang, name))').eq('event_id', eventId).order('sort_order') as never) : Promise.resolve([]), [eventId]);
  const classes = useAsync(() => q<ClassRow[]>(backend.from('classes').select('id, name, grade').order('name') as never));
  const flights = useAsync(() => eventId ? q<FlightRow[]>(backend.from('flights').select('id, station_id, class_id, flight_no, departs_at, duration_min, remark').eq('event_id', eventId).order('departs_at') as never) : Promise.resolve([]), [eventId]);
  const [gen, setGen] = useState(() => {
    const d = new Date(); d.setMinutes(Math.ceil(d.getMinutes() / 10) * 10 + 10, 0, 0);
    return { start: toLocal(d.toISOString()), minutes: 20, replace: true };
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  if (!events.length || stations.loading || classes.loading || flights.loading) return <PageLoader />;

  const cname = (s: Station) => s.countries.country_translations.find((x) => x.lang === lang)?.name ?? s.countries.country_translations.find((x) => x.lang === 'en')?.name ?? s.countries.iso2;
  const classSort = (a: ClassRow, b: ClassRow) => (parseInt(a.grade ?? a.name) || 99) - (parseInt(b.grade ?? b.name) || 99) || a.name.localeCompare(b.name);
  const classList = [...(classes.data ?? [])].sort(classSort);

  async function generate() {
    setBusy(true); setErr(''); setOk('');
    try {
      const n = await rpc<number>('admin_generate_flights', { p_event_id: eventId, p_start: fromLocal(gen.start), p_minutes: Number(gen.minutes), p_replace: gen.replace });
      setOk(t('flights_created', { n })); await flights.reload();
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }
  async function update(f: FlightRow, patch: Partial<FlightRow>) {
    setErr('');
    try { await q(backend.from('flights').update(patch).eq('id', f.id) as never); await flights.reload(); } catch (e) { setErr(errorText(e, t)); }
  }
  async function add() {
    setErr('');
    const list = flights.data ?? [];
    const last = list[list.length - 1];
    const nextNo = `AJ${100 + list.length + 1}`;
    try {
      await q(backend.from('flights').insert({
        event_id: eventId, station_id: stations.data?.[0]?.id, class_id: classList[0]?.id ?? null, flight_no: nextNo,
        departs_at: last ? new Date(new Date(last.departs_at).getTime() + last.duration_min * 60_000).toISOString() : fromLocal(gen.start),
        duration_min: last?.duration_min ?? 20,
      }) as never);
      await flights.reload();
    } catch (e) { setErr(errorText(e, t)); }
  }
  const small = '!min-h-[38px] !py-1 text-sm';

  return (
    <div className="space-y-4">
      <PageHeader title={`✈ ${t('nav_flights')}`} actions={<>
        <EventPicker events={events} value={eventId} onChange={setEventId} />
        <Link to={eventId ? `/live/board/${eventId}` : '/live/board'} className="btn-gold btn-sm">🛫 {t('open_board')}</Link>
      </>} />
      {ok && <InfoBox tone="success">✓ {ok}</InfoBox>}
      <ErrorBox>{err}</ErrorBox>
      <Card className="space-y-3 p-5">
        <h2 className="font-bold">⚡ {t('flights_generate')}</h2>
        <p className="text-sm text-slate-500">{t('flights_help')}</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('flights_start')}><Input type="datetime-local" value={gen.start} onChange={(e) => setGen({ ...gen, start: e.target.value })} /></Field>
          <Field label={t('flights_minutes')}><Input type="number" min={5} max={240} className="w-28" value={gen.minutes} onChange={(e) => setGen({ ...gen, minutes: Number(e.target.value) })} /></Field>
          <Toggle checked={gen.replace} onChange={(v) => setGen({ ...gen, replace: v })} label={t('flights_replace')} />
          <Button variant="turq" loading={busy} disabled={!gen.start || !eventId} onClick={generate}>{t('flights_generate')}</Button>
        </div>
      </Card>

      <Card className="overflow-x-auto p-2">
        <table className="table-base">
          <thead><tr><th>{t('departs_at')}</th><th>{t('flight_no')}</th><th>{t('board_destination')}</th><th>{t('class')}</th><th>{t('duration_min')}</th><th>{t('remark')}</th><th /></tr></thead>
          <tbody>{(flights.data ?? []).map((f) => (
            <tr key={f.id}>
              <td><Input type="datetime-local" className={small} defaultValue={toLocal(f.departs_at)} onBlur={(e) => e.target.value && fromLocal(e.target.value) !== f.departs_at && update(f, { departs_at: fromLocal(e.target.value) })} /></td>
              <td><Input className={`${small} w-24 font-mono uppercase`} dir="ltr" defaultValue={f.flight_no} onBlur={(e) => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v && v !== f.flight_no) void update(f, { flight_no: v }); }} /></td>
              <td><div className="flex items-center gap-2">
                <Flag iso2={stations.data?.find((s) => s.id === f.station_id)?.countries.iso2 ?? 'un'} className="h-4 w-6" />
                <Select className={small} value={f.station_id} onChange={(e) => update(f, { station_id: e.target.value })}>
                  {stations.data?.map((s) => <option key={s.id} value={s.id}>{cname(s)}</option>)}</Select></div></td>
              <td><Select className={small} value={f.class_id ?? ''} onChange={(e) => update(f, { class_id: e.target.value || null })}>
                <option value="">—</option>{classList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></td>
              <td><Input type="number" min={5} max={240} className={`${small} w-20`} defaultValue={f.duration_min} onBlur={(e) => { const v = Number(e.target.value); if (v >= 5 && v <= 240 && v !== f.duration_min) void update(f, { duration_min: v }); }} /></td>
              <td><Select className={small} value={f.remark ?? ''} onChange={(e) => update(f, { remark: e.target.value || null })}>
                <option value="">{t('st_on_time')}</option><option value="delayed">{t('st_delayed')}</option>
                <option value="gate_change">{t('st_gate_change')}</option><option value="cancelled">{t('st_cancelled')}</option></Select></td>
              <td><Button size="sm" variant="ghost" className="!text-red-600" onClick={async () => { await backend.from('flights').delete().eq('id', f.id); void flights.reload(); }}>{t('delete')}</Button></td>
            </tr>))}
          </tbody>
        </table>
        {!flights.data?.length && <p className="p-6 text-center text-slate-500">{t('no_flights')}</p>}
        <div className="p-2"><Button variant="outline" size="sm" disabled={!stations.data?.length} onClick={add}>＋ {t('add_flight')}</Button></div>
      </Card>
    </div>
  );
}

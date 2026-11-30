import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useI18n, type Translatable } from '../../lib/i18n';
import { supabase } from '../../lib/supabase';
import { rpc, errorText } from '../../lib/api';
import type { Country, StationStatus } from '../../lib/types';
import { AppMark, EventLogo, Flag, SchoolLogo } from '../../components/Brand';
import { WorldMap } from '../../components/WorldMap';
import { LanguageSwitcher, RequireRole } from '../../components/Shell';
import { ErrorBox, PageLoader, cx } from '../../components/ui';
import { useSelectedEvent } from '../staff/common';

type Live = {
  event: { id: string; name: Translatable }; hide_names: boolean; participants: number; eligible_students: number; stamps: number; completed_activities: number; achievements: number;
  countries: { country: Country; station_id: string; stamps: number; visitors: number }[];
  classes: { name: string; students: number; stamps: number }[];
  feed: { id: number; kind: 'stamp' | 'achievement'; class_name: string | null; display_name: string | null; label: { name?: Translatable; icon?: string }; created_at: string; country: Country | null }[];
};

function Counter({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const start = shown, diff = value - start; if (!diff) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 900); setShown(Math.round(start + diff * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <>{shown.toLocaleString()}</>;
}

function LiveInner() {
  const { eventId: param } = useParams();
  const nav = useNavigate();
  const { t, tr, lang, fmtNum } = useI18n();
  const sel = useSelectedEvent();
  const eventId = param || sel.eventId;
  const [d, setD] = useState<Live | null>(null);
  const [err, setErr] = useState('');
  const [flash, setFlash] = useState<string | null>(null);
  const lastFeed = useRef<number>(0);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    const load = async () => {
      try {
        const r = await rpc<Live>('live_stats', { p_event_id: eventId });
        if (!alive) return;
        const newest = r.feed[0];
        if (newest && newest.id !== lastFeed.current && lastFeed.current !== 0 && newest.country) {
          setFlash(newest.country.iso_numeric); setTimeout(() => setFlash(null), 4000);
        }
        if (newest) lastFeed.current = newest.id;
        setD(r); setErr('');
      } catch (e) { setErr(errorText(e, t)); }
    };
    void load();
    const poll = setInterval(load, 10000);
    const ch = supabase.channel(`live-${eventId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'live_feed', filter: `event_id=eq.${eventId}` }, () => void load())
      .subscribe();
    return () => { alive = false; clearInterval(poll); void supabase.removeChannel(ch); };
  }, [eventId, t]);

  if (!eventId) return <PageLoader />;
  if (!d) return <div className="flex min-h-screen items-center justify-center bg-navy-950 text-white">{err ? <ErrorBox>{err}</ErrorBox> : <PageLoader />}</div>;

  const statuses: Record<string, StationStatus> = Object.fromEntries(d.countries.map((c) => [c.country.iso_numeric, c.stamps > 0 ? 'completed' : c.visitors > 0 ? 'in_progress' : 'not_visited']));
  const maxClass = Math.max(1, ...d.classes.map((c) => c.stamps / Math.max(1, c.students)));
  const cname = (c: Country) => c.tr[lang]?.name ?? c.tr.en?.name ?? c.iso2;

  return (
    <div ref={root} className="min-h-screen overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-[#06261f] p-6 text-white">
      <header className="mb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4"><SchoolLogo className="h-16 w-16" /><AppMark size={64} /><EventLogo className="h-16 w-16 rounded-full bg-white p-0.5" /></div>
        <div className="text-center">
          <h1 className="gold-foil font-display text-3xl font-bold tracking-wider xl:text-5xl">{t('live_headline')}</h1>
          <p className="mt-1 text-lg text-turq-200 xl:text-2xl">{tr(d.event.name)}</p>
        </div>
        <div className="flex items-center gap-2 no-print">
          <LanguageSwitcher light />
          <button className="btn btn-sm border border-white/20 text-white" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen())}>⛶ {t('live_fullscreen')}</button>
          <button className="btn btn-sm text-white/70" onClick={() => nav(-1)}>✕</button>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-4">
            {[[t('live_participants'), d.participants, '🧭', `/ ${fmtNum(d.eligible_students)}`], [t('live_stamps'), d.stamps, '🛂', ''], [t('live_activities'), d.completed_activities, '🏆', '']].map(([label, v, icon, sub]) => (
              <div key={String(label)} className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur">
                <div className="text-sm text-turq-200 xl:text-lg">{icon} {label}</div>
                <div className="text-5xl font-bold text-gold-300 xl:text-7xl"><Counter value={Number(v)} /> <span className="text-xl text-white/40">{sub}</span></div>
              </div>
            ))}
          </div>
          <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-navy-950/60 p-3">
            <WorldMap statuses={statuses} pulse={flash ? [flash] : d.countries.filter((c) => c.stamps > 0).map((c) => c.country.iso_numeric)} dark ariaLabel={t('live_headline')} />
            <div className="absolute bottom-3 start-3 flex flex-wrap gap-2">
              {d.countries.map((c) => (
                <div key={c.station_id} className={cx('flex items-center gap-2 rounded-full bg-navy-900/80 px-3 py-1.5 text-sm ring-1 ring-white/10 transition', flash === c.country.iso_numeric && 'scale-110 ring-gold-400')}>
                  <Flag iso2={c.country.iso2} className="h-4 w-6" /><span>{cname(c.country)}</span><b className="text-gold-300">{c.stamps}</b>
                </div>
              ))}
            </div>
          </div>
        </div>

        <aside className="space-y-5">
          <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
            <h2 className="mb-3 font-display tracking-widest text-gold-300">{t('live_latest')}</h2>
            <ul className="space-y-2">
              {d.feed.slice(0, 8).map((f, i) => (
                <li key={f.id} className={cx('flex items-center gap-3 rounded-2xl bg-white/5 p-2.5', i === 0 && 'anim-slide-up ring-1 ring-gold-400/50')}>
                  {f.country ? <Flag iso2={f.country.iso2} className="h-7 w-10" /> : <span className="text-2xl">{f.label.icon}</span>}
                  <div className="min-w-0 text-sm">
                    <div className="font-semibold">{(d.hide_names ? null : f.display_name) ?? t('a_student')}{f.class_name && <span className="text-white/50"> · {f.class_name}</span>}</div>
                    <div className="truncate text-turq-200">{f.kind === 'stamp' && f.country ? t('earned_stamp_from', { country: cname(f.country) }) : t('unlocked', { name: tr(f.label.name) })}</div>
                  </div>
                </li>
              ))}
              {!d.feed.length && <li className="text-white/50">…</li>}
            </ul>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
            <h2 className="mb-3 font-display tracking-widest text-gold-300">{t('live_class_progress')}</h2>
            <div className="space-y-3">{d.classes.map((c) => {
              const v = c.stamps / Math.max(1, c.students);
              return (<div key={c.name}><div className="mb-1 flex justify-between text-sm"><span>{c.name}</span><span className="text-white/60">{c.stamps} 🛂</span></div>
                <div className="h-3 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-turq-400 to-gold-400 transition-all duration-1000" style={{ width: `${(v / maxClass) * 100}%` }} /></div></div>);
            })}</div>
          </div>
        </aside>
      </div>
      <Link to="/" className="sr-only">home</Link>
    </div>
  );
}

export default function LiveScreen() {
  return <RequireRole roles={['admin', 'teacher']}><LiveInner /></RequireRole>;
}

// Airport-style departures board for the projector (/live/board).
// Each flight = one class going to one country station at a set time (admin: Flight schedule).
// Split-flap letters, a live clock, statuses that change by themselves, and the whole board
// cycling English → العربية → עברית like a real airport display.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { pickTr, useI18n, type Translatable } from '../../lib/i18n';
import { STRINGS, type Lang, type StringKey } from '../../lib/strings';
import { rpc, errorText } from '../../lib/api';
import type { Country } from '../../lib/types';
import { AppMark, Flag } from '../../components/Brand';
import { RequireRole } from '../../components/Shell';
import { PageLoader, cx } from '../../components/ui';
import { useSelectedEvent } from '../staff/common';

type Flight = {
  id: string; flight_no: string; departs_at: string; duration_min: number; remark: 'delayed' | 'cancelled' | 'gate_change' | null;
  gate: Translatable; country: Country; class_name: string | null; class_students: number; class_stamps: number;
};
type Board = { server_now: string; event: { id: string; name: Translatable }; flights: Flight[] };
type Status = 'on_time' | 'boarding' | 'departed' | 'arrived' | 'delayed' | 'cancelled' | 'gate_change';

const LANG_CYCLE: Lang[] = ['en', 'ar', 'he'];
const LANG_MS = 10_000, PAGE_MS = 15_000, ROWS = 9, BOARDING_MIN = 10;
const FLAP = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:./-';

const STATUS_COLOR: Record<Status, string> = {
  on_time: 'text-[#f5f1e3]', boarding: 'text-[#4ade80]', departed: 'text-[#fbbf24]', arrived: 'text-[#5eead4]',
  delayed: 'text-[#fb923c]', cancelled: 'text-[#f87171]', gate_change: 'text-[#fbbf24]',
};

function statusOf(f: Flight, now: number): Status {
  if (f.remark === 'cancelled') return 'cancelled';
  const dep = new Date(f.departs_at).getTime();
  const end = dep + f.duration_min * 60_000;
  if (now >= end) return 'arrived';
  if (now >= dep) return 'departed';
  if (f.remark) return f.remark;
  if (now >= dep - BOARDING_MIN * 60_000) return 'boarding';
  return 'on_time';
}

/** One split-flap character: flips through the drum to the new letter. */
function FlapChar({ ch, className }: { ch: string; className?: string }) {
  const target = FLAP.includes(ch) ? ch : ' ';
  const [shown, setShown] = useState(target);
  const [tick, setTick] = useState(0);
  const cur = useRef(target);
  useEffect(() => {
    if (cur.current === target) return;
    let i = FLAP.indexOf(cur.current);
    const goal = FLAP.indexOf(target);
    const steps = Math.min(7, (goal - i + FLAP.length) % FLAP.length);
    let n = 0;
    const id = setInterval(() => {
      n++;
      i = n >= steps ? goal : (i + 1) % FLAP.length;
      cur.current = FLAP[i];
      setShown(FLAP[i]); setTick((x) => x + 1);
      if (n >= steps) clearInterval(id);
    }, 55);
    return () => clearInterval(id);
  }, [target]);
  return (
    <span className={cx('flap-tile', className)}>
      <span key={tick} className="flap-glyph">{shown === ' ' ? ' ' : shown}</span>
    </span>
  );
}

/** A row of flap tiles for Latin text; Arabic/Hebrew flips as one panel (letters must stay joined). */
function Flaps({ text, len, className, align = 'start' }: { text: string; len: number; className?: string; align?: 'start' | 'end' }) {
  const latin = /^[\x20-\x7E]*$/.test(text);
  if (!latin) {
    return (
      <span className={cx('flap-panel', className)} style={{ minWidth: `${len * 0.78}em` }} dir="auto">
        <span key={text} className="flap-glyph block truncate">{text}</span>
      </span>
    );
  }
  const up = text.toUpperCase().slice(0, len);
  const padded = align === 'end' ? up.padStart(len, ' ') : up.padEnd(len, ' ');
  return <span className="inline-flex gap-[3px]" dir="ltr">{padded.split('').map((c, i) => <FlapChar key={i} ch={c} className={className} />)}</span>;
}

function Clock({ offset }: { offset: number }) {
  const [now, setNow] = useState(Date.now() + offset);
  useEffect(() => { const id = setInterval(() => setNow(Date.now() + offset), 1000); return () => clearInterval(id); }, [offset]);
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    <div className="text-end" dir="ltr">
      <div className="font-mono text-6xl font-bold tabular-nums tracking-wider text-[#ffd23f] xl:text-7xl">{p(d.getHours())}:{p(d.getMinutes())}<span className="text-4xl text-[#ffd23f]/70 xl:text-5xl">:{p(d.getSeconds())}</span></div>
      <div className="mt-1 text-lg uppercase tracking-[0.3em] text-white/60">{d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</div>
    </div>
  );
}

function BoardInner() {
  const { eventId: param } = useParams();
  const nav = useNavigate();
  const { t } = useI18n();
  const sel = useSelectedEvent();
  const eventId = param || sel.eventId;
  const [d, setD] = useState<Board | null>(null);
  const [offset, setOffset] = useState(0);
  const [err, setErr] = useState('');
  const [li, setLi] = useState(0);
  const [page, setPage] = useState(0);
  const [now, setNow] = useState(Date.now());
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    const load = async () => {
      try {
        const r = await rpc<Board>('flight_board', { p_event_id: eventId });
        if (!alive) return;
        setOffset(new Date(r.server_now).getTime() - Date.now());
        setD(r); setErr('');
      } catch (e) { setErr(errorText(e, t)); }
    };
    void load();
    const poll = setInterval(load, 15_000);
    return () => { alive = false; clearInterval(poll); };
  }, [eventId, t]);
  useEffect(() => { const id = setInterval(() => setLi((x) => (x + 1) % LANG_CYCLE.length), LANG_MS); return () => clearInterval(id); }, []);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(id); }, []);

  const bl = LANG_CYCLE[li];
  const L = (k: StringKey) => STRINGS[bl][k] ?? STRINGS.en[k];
  const serverNow = now + offset;

  // Like a real board: flights leave the display a few minutes after they arrive.
  const rows = useMemo(() => (d?.flights ?? []).filter((f) => {
    const end = new Date(f.departs_at).getTime() + f.duration_min * 60_000;
    return serverNow < end + 3 * 60_000;
  }), [d, serverNow]);
  const pages = Math.max(1, Math.ceil(rows.length / ROWS));
  useEffect(() => { const id = setInterval(() => setPage((p) => (p + 1) % pages), PAGE_MS); return () => clearInterval(id); }, [pages]);
  const shown = rows.slice((page % pages) * ROWS, (page % pages) * ROWS + ROWS);

  if (!eventId) return <PageLoader />;
  const timeOf = (iso: string) => { const x = new Date(iso); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
  const head = 'px-3 pb-3 text-start text-base font-semibold uppercase tracking-[0.25em] text-[#ffd23f]/80 xl:text-lg';

  return (
    <div ref={root} className="departures-board flex min-h-screen flex-col overflow-hidden bg-[#0b0d10] text-[#f5f1e3]" dir="ltr">
      <style>{`
        .departures-board .flap-tile{position:relative;display:inline-flex;align-items:center;justify-content:center;width:.78em;height:1.18em;border-radius:.12em;
          background:linear-gradient(#24272c 0 49%,#0d0f12 49% 51%,#1b1e22 51%);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 2px 3px rgba(0,0,0,.6);
          font-family:'Rubik','Arial Narrow',sans-serif;font-weight:600;line-height:1;overflow:hidden}
        .departures-board .flap-panel{position:relative;display:inline-flex;align-items:center;height:1.18em;padding:0 .3em;border-radius:.12em;max-width:100%;
          background:linear-gradient(#24272c 0 49%,#0d0f12 49% 51%,#1b1e22 51%);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 2px 3px rgba(0,0,0,.6);
          font-family:'Rubik',sans-serif;font-weight:600;line-height:1;overflow:hidden}
        .departures-board .flap-glyph{display:inline-block;animation:flapIn .16s ease-out;transform-origin:50% 50%}
        @keyframes flapIn{0%{transform:scaleY(.15);filter:brightness(1.8)}100%{transform:scaleY(1);filter:none}}
        @keyframes boardBlink{0%,55%{opacity:1}56%,100%{opacity:.25}}
        .departures-board .blink{animation:boardBlink 1.1s steps(1) infinite}
        @keyframes boardTicker{from{transform:translateX(100%)}to{transform:translateX(-100%)}}
        @media (prefers-reduced-motion: reduce){.departures-board .flap-glyph,.departures-board .blink{animation:none}}
      `}</style>

      <header className="flex items-center justify-between gap-6 border-b-4 border-[#ffd23f] bg-[#111418] px-8 py-5">
        <div className="flex items-center gap-5">
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-[#ffd23f] text-5xl text-[#111418]" aria-hidden>🛫</div>
          <div>
            <div className="text-5xl font-bold tracking-[0.12em] xl:text-6xl" dir="auto">{L('departures').toUpperCase()}</div>
            <div className="mt-1 text-xl text-white/60" dir="auto">{L('airline')}{d ? ` · ${pickTr(d.event.name, bl)}` : ''}</div>
          </div>
        </div>
        <div className="flex items-center gap-6">
          <Clock offset={offset} />
          <AppMark size={96} />
        </div>
      </header>

      <div className="no-print absolute end-3 top-3 z-10 flex gap-2 opacity-30 transition hover:opacity-100">
        <button className="rounded-lg bg-white/10 px-3 py-1 text-sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen())}>⛶</button>
        <Link to="/live" className="rounded-lg bg-white/10 px-3 py-1 text-sm">📺</Link>
        <button className="rounded-lg bg-white/10 px-3 py-1 text-sm" onClick={() => nav(-1)}>✕</button>
      </div>

      <main className="flex-1 px-6 pt-5 text-[2.1rem] xl:text-[2.6rem]">
        {err && <div className="rounded-xl bg-red-900/60 p-4 text-xl">{err}</div>}
        {!d && !err ? <div className="flex h-64 items-center justify-center"><PageLoader /></div> : null}
        {d && !rows.length && <div className="mt-24 text-center text-3xl text-white/60" dir="auto">{L('no_flights')}</div>}
        {d && rows.length > 0 && (
          <table className="w-full table-fixed border-separate border-spacing-y-[10px]">
            <colgroup><col style={{ width: '11%' }} /><col style={{ width: '11%' }} /><col style={{ width: '25%' }} /><col style={{ width: '23%' }} /><col style={{ width: '7%' }} /><col style={{ width: '23%' }} /></colgroup>
            <thead>
              <tr>
                <th className={head} dir="auto">{L('board_time')}</th>
                <th className={head} dir="auto">{L('board_flight')}</th>
                <th className={head} dir="auto">{L('board_destination')}</th>
                <th className={head} dir="auto">{L('board_gate')}</th>
                <th className={head} dir="auto">{L('board_class')}</th>
                <th className={head} dir="auto">{L('board_remarks')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => {
                const st = statusOf(f, serverNow);
                const name = (f.country.tr[bl]?.name ?? f.country.tr.en?.name ?? f.country.iso2);
                let remark = L(`st_${st}` as StringKey);
                if (st === 'arrived' && f.class_name && f.class_students > 0) remark += ` ${f.class_stamps}/${f.class_students}`;
                return (
                  <tr key={f.id} className="bg-[#14171b]">
                    <td className="rounded-s-xl px-3 py-2"><Flaps text={timeOf(f.departs_at)} len={5} className="text-[#ffd23f]" /></td>
                    <td className="px-3 py-2"><Flaps text={f.flight_no} len={5} /></td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-3"><Flag iso2={f.country.iso2} className="h-[0.9em] w-[1.3em] shrink-0" /><Flaps text={name} len={11} /></span>
                    </td>
                    <td className="overflow-hidden px-3 py-2 text-[0.5em]"><Flaps text={pickTr(f.gate, bl) || '—'} len={21} /></td>
                    <td className="px-3 py-2"><Flaps text={f.class_name ?? '—'} len={3} /></td>
                    <td className={cx('rounded-e-xl px-3 py-2 text-[0.8em]', STATUS_COLOR[st], st === 'boarding' && 'blink')}><Flaps text={remark} len={13} className={STATUS_COLOR[st]} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </main>

      <footer className="flex items-center gap-4 border-t border-white/10 bg-[#111418] px-6 py-3 text-xl">
        <span className="shrink-0 rounded-md bg-[#ffd23f] px-3 py-1 font-bold text-[#111418]">✈ {pages > 1 ? `${(page % pages) + 1}/${pages}` : 'AJ'}</span>
        <div className="relative h-8 flex-1 overflow-hidden">
          <div key={bl} className="absolute whitespace-nowrap text-white/80" dir="auto" style={{ animation: `boardTicker ${LANG_MS}ms linear` }}>{L('board_ticker')}</div>
        </div>
      </footer>
    </div>
  );
}

export default function DeparturesBoard() {
  return <RequireRole roles={['admin', 'teacher']}><BoardInner /></RequireRole>;
}

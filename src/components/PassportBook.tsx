import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PassportData, Stamp } from '../lib/types';
import { useI18n } from '../lib/i18n';
import { usePrefs } from '../lib/prefs';
import { elementsToPdf } from '../lib/export';
import { AppMark, Flag, SchoolLogo } from './Brand';
import { PassportStamp, EmptyStampSlot } from './PassportStamp';
import { AchievementBadge } from './Achievement';
import { WorldMap } from './WorldMap';
import { Button, Modal, ProgressBar, cx } from './ui';

const STAMPS_PER_PAGE = 4;

function mrz(p: PassportData) {
  const clean = (s: string) => s.normalize('NFKD').replace(/[^A-Za-z]/g, '').toUpperCase();
  const l1 = `P<AJY${clean(p.student.last_name) || 'EXPLORER'}<<${clean(p.student.first_name)}`.padEnd(44, '<').slice(0, 44);
  const l2 = `${p.student.passport_number.replace(/[^A-Z0-9]/g, '')}<<AJYAL<<${p.totals.stamps}STAMPS<<${p.totals.points}PTS`.padEnd(44, '<').slice(0, 44);
  return [l1, l2];
}

export function PassportCover({ p, onOpen, opening }: { p: PassportData; onOpen?: () => void; opening?: boolean }) {
  const { t, tr, fmtDate } = useI18n();
  return (
    <button type="button" onClick={onOpen} disabled={!onOpen} aria-label={t('tap_to_open')}
      className={cx('passport-cover relative flex aspect-[3/4.2] w-full flex-col items-center justify-between overflow-hidden rounded-[22px] p-6 text-center text-white shadow-passport', opening && 'anim-cover-open')}>
      <div className="absolute inset-2 rounded-[18px] border border-gold-400/40" />
      <div className="relative flex flex-col items-center gap-1">
        <SchoolLogo className="h-12 w-12 ring-2 ring-gold-400/60" />
        <div className="gold-foil mt-2 font-display text-lg font-bold tracking-[0.2em]">{t('cover_line1')}</div>
        <div className="gold-foil font-display text-sm tracking-[0.35em]">{t('cover_line2')}</div>
      </div>
      <div className="relative"><AppMark size={120} className="drop-shadow-xl" /></div>
      <div className="relative w-full space-y-2">
        <div className="gold-foil font-display text-xl font-bold tracking-[0.3em]">{t('cover_line3')}</div>
        <div className="mx-auto flex max-w-[90%] items-center gap-3 rounded-xl bg-white/5 p-2 text-start ring-1 ring-gold-400/30">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/10 text-2xl">
            {p.student.avatar_url ? <img src={p.student.avatar_url} alt="" className="h-full w-full object-cover" /> : (p.student.avatar_emoji ?? '🧭')}
          </span>
          <span className="min-w-0 text-xs leading-snug">
            <span className="block truncate text-sm font-semibold text-white">{p.student.first_name} {p.student.last_name}</span>
            <span className="block text-gold-200">{p.student.classes.map((c) => c.name).join(', ')} · {p.student.passport_number}</span>
            <span className="block text-navy-200">{t('issued')}: {fmtDate(p.student.created_at)}{p.event ? ` · ${tr(p.event.name)}` : ''}</span>
          </span>
        </div>
        {onOpen && <div className="animate-pulse text-xs text-turq-200">👆 {t('tap_to_open')}</div>}
      </div>
    </button>
  );
}

function Page({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="passport-page relative flex aspect-[3/4.2] w-full flex-col overflow-hidden rounded-[22px] p-5 shadow-passport ring-1 ring-gold-300/40">
      <div className="mb-3 flex items-center justify-between border-b border-dashed border-navy-200 pb-2">
        <h3 className="font-display text-sm font-bold tracking-[0.2em] text-navy-800">{title}</h3>
        <span className="font-mono text-[11px] text-navy-400">{t('page', { n })}</span>
      </div>
      <div className="relative min-h-0 flex-1">{children}</div>
      <div className="pointer-events-none absolute bottom-2 start-1/2 -translate-x-1/2 font-display text-[9px] tracking-[0.4em] text-navy-300 rtl:translate-x-1/2">AJYAL · PASSPORT</div>
    </div>
  );
}

function ProfilePage({ p, n }: { p: PassportData; n: number }) {
  const { t, tr, fmtDate } = useI18n();
  const rows: [string, ReactNode][] = [
    [t('surname'), p.student.last_name || '—'], [t('given_names'), p.student.first_name], [t('class'), p.student.classes.map((c) => c.name).join(', ') || '—'],
    [t('passport_no'), <span className="font-mono" key="pn">{p.student.passport_number}</span>], [t('issued'), fmtDate(p.student.created_at)], [t('event'), p.event ? tr(p.event.name) : '—'],
  ];
  return (
    <Page n={n} title={t('traveler_profile')}>
      <div className="flex h-full flex-col gap-3">
        <div className="flex gap-3">
          <div className="flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-b from-turq-100 to-navy-100 text-5xl ring-1 ring-navy-200">
            {p.student.avatar_url ? <img src={p.student.avatar_url} alt="" className="h-full w-full object-cover" /> : (p.student.avatar_emoji ?? '🧭')}
          </div>
          <dl className="grid min-w-0 flex-1 grid-cols-1 gap-1 text-xs">
            {rows.map(([k, v]) => (<div key={k} className="min-w-0"><dt className="text-[10px] uppercase tracking-wide text-navy-400">{k}</dt><dd className="truncate font-semibold text-navy-900">{v}</dd></div>))}
          </dl>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-white/70 p-2"><div className="text-xl font-bold text-navy-900">{p.totals.required_done}</div><div className="text-[10px] text-navy-500">{t('countries_visited')}</div></div>
          <div className="rounded-xl bg-white/70 p-2"><div className="text-xl font-bold text-turq-700">{p.totals.stamps}</div><div className="text-[10px] text-navy-500">{t('stamps')}</div></div>
          <div className="rounded-xl bg-white/70 p-2"><div className="text-xl font-bold text-gold-700">{p.totals.points}</div><div className="text-[10px] text-navy-500">{t('total_points')}</div></div>
        </div>
        <div><div className="mb-1 flex justify-between text-xs"><span>{t('completion')}</span><b>{p.totals.completion_pct}%</b></div><ProgressBar value={p.totals.completion_pct} /></div>
        <div className="mt-auto space-y-0.5 rounded-md bg-white/80 p-2 font-mono text-[9.5px] leading-tight tracking-[0.12em] text-navy-700" dir="ltr" aria-hidden>
          {mrz(p).map((l) => <div key={l} className="truncate">{l}</div>)}
        </div>
      </div>
    </Page>
  );
}

function MapPage({ p, n }: { p: PassportData; n: number }) {
  const { t, lang } = useI18n();
  const statuses = Object.fromEntries(p.stations.map((s) => [s.country.iso_numeric, s.status]));
  const route = [...p.stamps].sort((a, b) => a.awarded_at.localeCompare(b.awarded_at)).map((s) => s.country.iso_numeric);
  return (
    <Page n={n} title={t('travel_map')}>
      <div className="flex h-full flex-col gap-2">
        <div className="overflow-hidden rounded-xl bg-white/60 ring-1 ring-navy-100"><WorldMap statuses={statuses} route={route} ariaLabel={t('travel_map')} /></div>
        <Legend />
        <ul className="grid grid-cols-2 gap-1.5 overflow-hidden text-xs">
          {p.stations.map((s) => (
            <li key={s.station_id} className="flex items-center gap-1.5 truncate">
              <Flag iso2={s.country.iso2} className="h-3.5 w-5" />
              <span className="truncate">{s.country.tr[lang]?.name ?? s.country.tr.en?.name}</span>
              <span aria-hidden>{s.status === 'completed' ? '✅' : s.status === 'in_progress' ? '🟡' : '⚪'}</span>
            </li>
          ))}
        </ul>
      </div>
    </Page>
  );
}

export function Legend() {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap justify-center gap-3 text-[11px] text-navy-700">
      <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-sm bg-slate-400" />{t('legend_not_visited')}</span>
      <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-sm bg-yellow-400" />{t('legend_in_progress')}</span>
      <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-sm bg-green-500" />{t('legend_completed')}</span>
    </div>
  );
}

function StampsPage({ p, n, slots, onStamp, holder }: { p: PassportData; n: number; slots: (Stamp | string)[]; onStamp: (s: Stamp) => void; holder: string }) {
  const { t } = useI18n();
  return (
    <Page n={n} title={t('stamp_collection')}>
      <div className="grid h-full grid-cols-2 grid-rows-2 place-items-center gap-1">
        {slots.map((s, i) => typeof s === 'string'
          ? <EmptyStampSlot key={i} label={s} size={118} />
          : <button key={s.id} onClick={() => onStamp(s)} className="transition hover:scale-105" aria-label={s.country.tr.en?.name}><PassportStamp stamp={s} holder={holder} size={142} /></button>)}
      </div>
      <span className="sr-only">{p.totals.stamps}</span>
    </Page>
  );
}

function AchievementsPage({ p, n }: { p: PassportData; n: number }) {
  const { t } = useI18n();
  return (
    <Page n={n} title={t('achievements_page')}>
      <div className="grid h-full grid-cols-3 content-start gap-3 overflow-y-auto">
        {p.achievements.map((a) => <AchievementBadge key={a.id} a={a} size="sm" />)}
      </div>
    </Page>
  );
}

/** Interactive passport with cover animation, page turns, stamp zoom and PDF export. */
export function PassportBook({ p, startAt }: { p: PassportData; startAt?: 'stamps' | 'map' }) {
  const { t, lang, fmtDate } = useI18n();
  const { prefs } = usePrefs();
  const holder = `${p.student.first_name} ${p.student.last_name}`.trim();
  const [open, setOpen] = useState(!!startAt);
  const [opening, setOpening] = useState(false);
  const [zoom, setZoom] = useState<Stamp | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const stampSlots = useMemo(() => {
    const earned = [...p.stamps].sort((a, b) => a.awarded_at.localeCompare(b.awarded_at));
    const remaining = p.stations.filter((s) => !s.stamp).map((s) => s.country.tr[lang]?.name ?? s.country.tr.en?.name ?? '');
    const all: (Stamp | string)[] = [...earned, ...remaining];
    if (all.length === 0) all.push(t('empty_stamp_page'));
    const pages: (Stamp | string)[][] = [];
    for (let i = 0; i < all.length; i += STAMPS_PER_PAGE) pages.push(all.slice(i, i + STAMPS_PER_PAGE));
    return pages;
  }, [p, lang, t]);

  const pages = [
    (k: number) => <ProfilePage key="profile" p={p} n={k} />,
    (k: number) => <MapPage key="map" p={p} n={k} />,
    ...stampSlots.map((slots, i) => (k: number) => <StampsPage key={`st${i}`} p={p} n={k} slots={slots} onStamp={setZoom} holder={holder} />),
    (k: number) => <AchievementsPage key="ach" p={p} n={k} />,
  ];
  const [idx, setIdx] = useState(startAt === 'stamps' ? 2 : startAt === 'map' ? 1 : 0);
  const [turn, setTurn] = useState<'next' | 'prev' | null>(null);
  const touchX = useRef<number | null>(null);

  const go = (d: 1 | -1) => {
    const j = idx + d;
    if (j < 0 || j >= pages.length || turn) return;
    if (prefs.reduceMotion) { setIdx(j); return; }
    setTurn(d === 1 ? 'next' : 'prev');
    setTimeout(() => { setIdx(j); setTurn(null); }, 360);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!open) return;
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  function openCover() {
    if (prefs.reduceMotion) { setOpen(true); return; }
    setOpening(true);
    setTimeout(() => { setOpen(true); setOpening(false); }, 1000);
  }

  async function downloadPdf() {
    setPdfBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 300));
      const root = printRef.current!;
      await Promise.all(Array.from(root.querySelectorAll('img')).map((img) => img.decode().catch(() => undefined)));
      const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-pdf-page]'));
      await elementsToPdf(nodes, `ajyal-passport-${p.student.passport_number}.pdf`);
    } finally { setPdfBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className="mx-auto w-full max-w-sm" onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null || !open) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          const rtl = document.documentElement.dir === 'rtl';
          if (Math.abs(dx) > 50) go((dx < 0) !== rtl ? 1 : -1);
          touchX.current = null;
        }}>
        {!open ? (
          <div className="relative">
            {opening && <div className="absolute inset-0">{pages[0](1)}</div>}
            <div className="relative z-10"><PassportCover p={p} onOpen={openCover} opening={opening} /></div>
          </div>
        ) : (
          <div className={cx(turn === 'next' && 'anim-page-next', turn === 'prev' && 'anim-page-prev', !turn && 'anim-page-in')} aria-live="polite">
            {pages[idx](idx + 1)}
          </div>
        )}
      </div>
      {open && (
        <div className="mx-auto flex max-w-sm items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => (idx === 0 ? setOpen(false) : go(-1))}>{idx === 0 ? '📕' : t('previous')}</Button>
          <div className="flex gap-1" aria-hidden>{pages.map((_, i) => <span key={i} className={cx('h-1.5 w-4 rounded-full', i === idx ? 'bg-navy-800' : 'bg-navy-200')} />)}</div>
          <Button variant="outline" size="sm" onClick={() => go(1)} disabled={idx === pages.length - 1}>{t('next')}</Button>
        </div>
      )}
      <div className="flex justify-center"><Button variant="turq" onClick={downloadPdf} loading={pdfBusy}>⬇️ {pdfBusy ? t('generating_pdf') : t('download_passport')}</Button></div>

      <Modal open={!!zoom} onClose={() => setZoom(null)} title={zoom ? (zoom.country.tr[lang]?.name ?? zoom.country.tr.en?.name ?? '') : ''}>
        {zoom && (
          <div className="flex flex-col items-center gap-3">
            <div className="passport-page flex h-72 w-72 items-center justify-center rounded-3xl"><PassportStamp stamp={zoom} holder={holder} size={240} /></div>
            <dl className="grid w-full grid-cols-2 gap-2 text-sm">
              <dt className="text-slate-500">{t('date')}</dt><dd className="font-semibold">{fmtDate(zoom.awarded_at, true)}</dd>
              <dt className="text-slate-500">{t('score_label')}</dt><dd className="font-semibold">{zoom.score_pct}% · {zoom.points} {t('points')}</dd>
              <dt className="text-slate-500">{t('verification')}</dt><dd className="font-mono font-semibold">{zoom.verification_code}</dd>
            </dl>
          </div>
        )}
      </Modal>

      {/* Off-screen A4 pages used for the PDF export (rendered by the browser → correct Arabic/Hebrew shaping). */}
      {pdfBusy && (
        <div ref={printRef} className="pointer-events-none fixed -start-[10000px] top-0" aria-hidden>
          <div data-pdf-page className="flex h-[1123px] w-[794px] items-center justify-center bg-white p-16"><div className="w-[520px]"><PassportCover p={p} /></div></div>
          <div data-pdf-page className="grid h-[1123px] w-[794px] grid-cols-1 gap-8 bg-white p-14">
            <div className="mx-auto w-[460px]"><ProfilePage p={p} n={1} /></div>
          </div>
          <div data-pdf-page className="flex h-[1123px] w-[794px] items-center justify-center bg-white p-14"><div className="w-[600px]"><MapPage p={p} n={2} /></div></div>
          {stampSlots.map((slots, i) => (
            <div data-pdf-page key={i} className="flex h-[1123px] w-[794px] items-center justify-center bg-white p-14"><div className="w-[600px]"><StampsPage p={p} n={3 + i} slots={slots} onStamp={() => {}} holder={holder} /></div></div>
          ))}
          <div data-pdf-page className="flex h-[1123px] w-[794px] items-center justify-center bg-white p-14"><div className="w-[600px]"><AchievementsPage p={p} n={3 + stampSlots.length} /></div></div>
        </div>
      )}
    </div>
  );
}

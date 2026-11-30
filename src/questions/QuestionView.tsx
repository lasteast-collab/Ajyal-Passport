import { useEffect, useState, type DragEvent } from 'react';
import { useI18n } from '../lib/i18n';
import type { AnswerResponse, QuestionPayload } from '../lib/types';
import { WorldMap, mapCountryName } from '../components/WorldMap';
import { cx } from '../components/ui';

type Props = { q: QuestionPayload; value: AnswerResponse | undefined; onChange: (v: AnswerResponse) => void; disabled?: boolean };

const CHOICE = ['multiple_choice', 'true_false', 'image_recognition', 'audio_comprehension', 'video_comprehension'];

export function isAnswered(q: QuestionPayload, v: AnswerResponse | undefined): boolean {
  if (!v) return false;
  if ('option_id' in v) return !!v.option_id;
  if ('option_ids' in v) return v.option_ids.length > 0;
  if ('text' in v) return v.text.trim().length > 0;
  if ('pairs' in v) return Object.keys(v.pairs).length === (q.config.left?.length ?? 0);
  if ('placement' in v) return Object.keys(v.placement).length === (q.config.items?.length ?? 0);
  if ('order' in v) return v.order.length > 0;
  if ('id' in v) return !!v.id;
  return false;
}

function Media({ url, type }: { url: string | null; type: string }) {
  if (!url) return null;
  const isAudio = type === 'audio_comprehension' || /\.(mp3|wav|ogg|m4a|aac)(\?|$)/i.test(url);
  const isVideo = type === 'video_comprehension' || /\.(mp4|webm|mov)(\?|$)/i.test(url);
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
  if (yt) return <div className="aspect-video overflow-hidden rounded-2xl"><iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${yt[1]}`} title="video" allowFullScreen /></div>;
  if (isAudio) return <audio controls src={url} className="w-full" preload="none" />;
  if (isVideo) return <video controls src={url} className="w-full rounded-2xl" preload="metadata" playsInline />;
  return <img src={url} alt="" className="mx-auto max-h-64 rounded-2xl object-contain shadow-sm ring-1 ring-navy-100" />;
}

function ChoiceQ({ q, value, onChange, disabled }: Props) {
  const { tr } = useI18n();
  const sel = value && 'option_id' in value ? value.option_id : null;
  const hasImages = q.options.some((o) => o.image_url);
  return (
    <div className={cx('grid gap-3', hasImages ? 'grid-cols-2' : 'grid-cols-1', q.type === 'true_false' && 'grid-cols-2')}>
      {q.options.map((o, i) => (
        <button key={o.id} type="button" disabled={disabled} aria-pressed={sel === o.id} onClick={() => onChange({ option_id: o.id })}
          className={cx('flex items-center gap-3 rounded-2xl border-2 p-3 text-start text-base font-medium transition active:scale-[.98]',
            hasImages && 'flex-col justify-center text-center', q.type === 'true_false' && 'justify-center py-5 text-lg',
            sel === o.id ? 'border-turq-500 bg-turq-50 text-navy-900 shadow' : 'border-navy-100 bg-white hover:border-turq-300')}>
          {!hasImages && q.type !== 'true_false' && (
            <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', sel === o.id ? 'bg-turq-500 text-white' : 'bg-navy-50 text-navy-600')}>{String.fromCharCode(65 + i)}</span>
          )}
          {o.image_url && <img src={o.image_url} alt="" className="h-24 w-full rounded-xl object-contain" />}
          <span>{q.type === 'true_false' ? (i === 0 ? '✅ ' : '❌ ') : ''}{tr(o.label)}</span>
        </button>
      ))}
    </div>
  );
}

function TapAllQ({ q, value, onChange, disabled }: Props) {
  const { tr, t } = useI18n();
  const sel = new Set(value && 'option_ids' in value ? value.option_ids : []);
  return (
    <div>
      <p className="mb-3 text-sm text-slate-500">{t('tap_all_instructions')}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {q.options.map((o) => {
          const on = sel.has(o.id);
          return (
            <button key={o.id} type="button" disabled={disabled} aria-pressed={on}
              onClick={() => { const n = new Set(sel); if (on) n.delete(o.id); else n.add(o.id); onChange({ option_ids: [...n] }); }}
              className={cx('relative rounded-2xl border-2 p-4 text-base font-semibold transition-all active:scale-95',
                on ? 'scale-[1.03] border-gold-400 bg-gold-50 shadow-lg' : 'border-navy-100 bg-white hover:-translate-y-0.5 hover:shadow')}>
              {on && <span className="anim-pop absolute -end-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-gold-400 text-sm" aria-hidden>★</span>}
              {o.image_url && <img src={o.image_url} alt="" className="mx-auto mb-2 h-16 object-contain" />}
              {tr(o.label)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TextQ({ q, value, onChange, disabled }: Props) {
  const { t } = useI18n();
  const text = value && 'text' in value ? value.text : '';
  const letters = (q.config.scrambled ?? '').split(/\s+|/).filter((c) => c.trim());
  return (
    <div className="space-y-4">
      {q.type === 'word_puzzle' && letters.length > 0 && (
        <div>
          <p className="mb-2 text-sm text-slate-500">{t('unscramble')}</p>
          <div className="flex flex-wrap justify-center gap-2" dir="ltr">
            {letters.map((c, i) => (
              <button type="button" key={i} disabled={disabled} onClick={() => onChange({ text: text + c.toLowerCase() })}
                className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-b from-gold-200 to-gold-400 font-display text-xl font-bold text-navy-900 shadow-md transition active:translate-y-0.5"
                style={{ transform: `rotate(${((i * 37) % 11) - 5}deg)` }}>{c}</button>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <input className="input text-lg" value={text} disabled={disabled} placeholder={t('type_answer')} aria-label={t('your_answer')}
          onChange={(e) => onChange({ text: e.target.value.slice(0, 200) })} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        {q.type === 'word_puzzle' && text && !disabled && <button type="button" className="btn-outline" onClick={() => onChange({ text: '' })} aria-label="clear">⌫</button>}
      </div>
    </div>
  );
}

const PAIR_COLORS = ['bg-sky-500', 'bg-amber-500', 'bg-fuchsia-500', 'bg-emerald-500', 'bg-rose-500', 'bg-indigo-500', 'bg-lime-600', 'bg-orange-600'];
function MatchQ({ q, value, onChange, disabled }: Props) {
  const { tr, t } = useI18n();
  const pairs = value && 'pairs' in value ? value.pairs : {};
  const [active, setActive] = useState<string | null>(null);
  const left = q.config.left ?? [], right = q.config.right ?? [];
  const colorOfLeft = (id: string) => PAIR_COLORS[left.findIndex((l) => l.id === id) % PAIR_COLORS.length];
  const leftOfRight = (rid: string) => Object.entries(pairs).find(([, r]) => r === rid)?.[0];
  function pickRight(rid: string) {
    if (!active) return;
    const n = Object.fromEntries(Object.entries(pairs).filter(([l, r]) => l !== active && r !== rid));
    n[active] = rid;
    onChange({ pairs: n }); setActive(null);
  }
  return (
    <div>
      <p className="mb-3 text-sm text-slate-500">{t('match_instructions')}</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          {left.map((l) => (
            <button key={l.id} type="button" disabled={disabled} onClick={() => setActive(active === l.id ? null : l.id)} aria-pressed={active === l.id}
              className={cx('flex w-full items-center gap-2 rounded-xl border-2 p-3 text-start font-medium transition', active === l.id ? 'border-turq-500 bg-turq-50 shadow' : 'border-navy-100 bg-white')}>
              <span className={cx('h-3 w-3 shrink-0 rounded-full', pairs[l.id] ? colorOfLeft(l.id) : 'bg-navy-100')} />{tr(l.label)}
            </button>
          ))}
        </div>
        <div className="space-y-2">
          {right.map((r) => {
            const lid = leftOfRight(r.id);
            return (
              <button key={r.id} type="button" disabled={disabled || !active} onClick={() => pickRight(r.id)}
                className={cx('flex w-full items-center gap-2 rounded-xl border-2 p-3 text-start transition', active ? 'border-dashed border-turq-300 bg-white hover:bg-turq-50' : 'border-navy-100 bg-white', lid && 'border-solid')}>
                <span className={cx('h-3 w-3 shrink-0 rounded-full', lid ? colorOfLeft(lid) : 'bg-navy-100')} />{tr(r.label)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DragDropQ({ q, value, onChange, disabled }: Props) {
  const { tr, t } = useI18n();
  const placement = value && 'placement' in value ? value.placement : {};
  const [held, setHeld] = useState<string | null>(null);
  const items = q.config.items ?? [], zones = q.config.zones ?? [];
  const place = (item: string, zone: string | null) => {
    const n = { ...placement };
    if (zone) n[item] = zone; else delete n[item];
    onChange({ placement: n }); setHeld(null);
  };
  const onDrop = (zone: string | null) => (e: DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) place(id, zone); };
  const Chip = ({ id }: { id: string }) => {
    const it = items.find((x) => x.id === id)!;
    return (
      <button type="button" draggable={!disabled} disabled={disabled} onDragStart={(e) => e.dataTransfer.setData('text/plain', id)}
        onClick={() => setHeld(held === id ? null : id)} aria-pressed={held === id}
        className={cx('cursor-grab rounded-full border-2 px-3 py-2 text-sm font-semibold shadow-sm transition active:cursor-grabbing', held === id ? 'border-gold-400 bg-gold-100 scale-105' : 'border-navy-100 bg-white')}>
        {tr(it.label)}
      </button>
    );
  };
  const unplaced = items.filter((i) => !placement[i.id]);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">{t('drag_instructions')}</p>
      <div className="flex min-h-[56px] flex-wrap gap-2 rounded-2xl bg-navy-50 p-3" onDragOver={(e) => e.preventDefault()} onDrop={onDrop(null)}
        onClick={(e) => { if (held && e.target === e.currentTarget) place(held, null); }}>
        {unplaced.map((i) => <Chip key={i.id} id={i.id} />)}
      </div>
      <div className={cx('grid gap-3', zones.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {zones.map((z) => (
          <div key={z.id} onDragOver={(e) => e.preventDefault()} onDrop={onDrop(z.id)} onClick={(e) => { if (held && (e.target as HTMLElement).closest('button') === null) place(held, z.id); }}
            role="group" aria-label={tr(z.label)}
            className={cx('min-h-[110px] rounded-2xl border-2 border-dashed p-3 transition', held ? 'border-turq-400 bg-turq-50/60' : 'border-navy-200 bg-white')}>
            <div className="mb-2 text-sm font-bold text-navy-700">{tr(z.label)}</div>
            <div className="flex flex-wrap gap-2">{items.filter((i) => placement[i.id] === z.id).map((i) => <Chip key={i.id} id={i.id} />)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function OrderQ({ q, value, onChange, disabled }: Props) {
  const { tr, t } = useI18n();
  const items = q.config.items ?? [];
  const order = value && 'order' in value && value.order.length ? value.order : items.map((i) => i.id);
  useEffect(() => { if (!value) onChange({ order: items.map((i) => i.id) }); /* eslint-disable-next-line */ }, [q.id]);
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= order.length) return;
    const n = [...order]; [n[i], n[j]] = [n[j], n[i]]; onChange({ order: n });
  };
  return (
    <div>
      <p className="mb-3 text-sm text-slate-500">{t('order_instructions')}</p>
      <ol className="space-y-2">
        {order.map((id, i) => {
          const it = items.find((x) => x.id === id);
          if (!it) return null;
          return (
            <li key={id} className="anim-page-in flex items-center gap-3 rounded-2xl border-2 border-navy-100 bg-white p-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-800 font-bold text-white">{i + 1}</span>
              <span className="flex-1 font-medium">{tr(it.label)}</span>
              <div className="flex flex-col">
                <button type="button" className="btn-ghost btn-sm !min-h-[32px]" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label="up">▲</button>
                <button type="button" className="btn-ghost btn-sm !min-h-[32px]" disabled={disabled || i === order.length - 1} onClick={() => move(i, 1)} aria-label="down">▼</button>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function GeoQ({ q, value, onChange, disabled }: Props) {
  const { t } = useI18n();
  const sel = value && 'id' in value ? value.id : null;
  return (
    <div>
      <p className="mb-2 text-sm text-slate-500">{t('map_instructions')}</p>
      <div className="overflow-hidden rounded-2xl ring-1 ring-navy-100">
        <WorldMap pickAny selected={sel} onSelect={(id) => { if (!disabled) onChange({ id }); }} ariaLabel={t('map_instructions')} />
      </div>
      {sel && <p className="mt-2 text-center text-sm font-semibold text-turq-700">{t('selected_country')}: {mapCountryName.get(sel) ?? sel}</p>}
      <span className="sr-only">{q.id}</span>
    </div>
  );
}

export function QuestionView(props: Props) {
  const { q } = props;
  let body = null;
  if (CHOICE.includes(q.type)) body = <ChoiceQ {...props} />;
  else if (q.type === 'mini_game') body = <TapAllQ {...props} />;
  else if (q.type === 'short_text' || q.type === 'word_puzzle') body = <TextQ {...props} />;
  else if (q.type === 'match_pairs') body = <MatchQ {...props} />;
  else if (q.type === 'drag_drop') body = <DragDropQ {...props} />;
  else if (q.type === 'ordering') body = <OrderQ {...props} />;
  else if (q.type === 'geography') body = <GeoQ {...props} />;
  return (
    <div className="space-y-4">
      <Media url={q.media_url} type={q.type} />
      {body}
    </div>
  );
}

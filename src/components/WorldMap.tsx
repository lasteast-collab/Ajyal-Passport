import { useMemo, useState } from 'react';
import { geoNaturalEarth1, geoPath, geoCentroid } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import world from 'world-atlas/countries-110m.json';
import type { StationStatus } from '../lib/types';
import { cx } from './ui';

type Props = {
  /** Countries in the event, by ISO numeric id → status. */
  statuses?: Record<string, StationStatus>;
  selected?: string | null;
  onSelect?: (isoNumeric: string, name: string) => void;
  /** Allow tapping any country (geography questions), not only event countries. */
  pickAny?: boolean;
  /** Ordered list of ISO numeric ids to connect with animated travel routes. */
  route?: string[];
  pulse?: string[];
  className?: string;
  ariaLabel?: string;
  dark?: boolean;
};

const W = 960, H = 500;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const countries = feature(world as any, (world as any).objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;
const projection = geoNaturalEarth1().fitExtent([[8, 8], [W - 8, H - 8]], { type: 'Sphere' } as never);
const path = geoPath(projection);
const centroids = new Map<string, [number, number]>();
/** English map name for a country id (ISO numeric). */
export const mapCountryName = new Map<string, string>(countries.features.map((f) => [String(f.id ?? ''), f.properties.name]));
for (const f of countries.features) if (f.id) centroids.set(String(f.id), projection(geoCentroid(f as Feature)) as [number, number]);

export const STATUS_FILL: Record<StationStatus, string> = { not_visited: '#94a3b8', in_progress: '#facc15', completed: '#22c55e' };

export function WorldMap({ statuses = {}, selected, onSelect, pickAny, route = [], pulse = [], className = '', ariaLabel = 'World map', dark }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const arcs = useMemo(() => {
    const pts = route.map((id) => centroids.get(id)).filter(Boolean) as [number, number][];
    return pts.slice(1).map((p, i) => {
      const a = pts[i];
      const mx = (a[0] + p[0]) / 2, my = (a[1] + p[1]) / 2 - Math.hypot(p[0] - a[0], p[1] - a[1]) * 0.25;
      return `M${a[0]},${a[1]} Q${mx},${my} ${p[0]},${p[1]}`;
    });
  }, [route]);
  const base = dark ? '#1e3a8a' : '#e2e8f0';
  const stroke = dark ? '#0a1636' : '#ffffff';

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cx('h-auto w-full', className)} role="img" aria-label={ariaLabel}>
      <path d={path({ type: 'Sphere' } as never) ?? ''} fill={dark ? '#0a1636' : '#eaf6ff'} />
      {countries.features.map((f) => {
        const id = String(f.id ?? '');
        const st = statuses[id];
        const interactive = !!onSelect && (pickAny || !!st);
        let fill = st ? STATUS_FILL[st] : base;
        if (selected && selected === id) fill = '#14b0a0';
        else if (interactive && hover === id) fill = pickAny && !st ? '#99f6e4' : fill;
        return (
          <path key={id || f.properties.name} d={path(f) ?? ''} fill={fill} stroke={selected === id ? '#0a1636' : stroke} strokeWidth={selected === id ? 1.5 : 0.5}
            className={cx(interactive && 'cursor-pointer transition-[fill] duration-200', st && 'drop-shadow-sm')}
            onMouseEnter={() => interactive && setHover(id)} onMouseLeave={() => setHover(null)}
            onClick={() => interactive && onSelect?.(id, f.properties.name)}
            tabIndex={interactive ? 0 : -1} role={interactive ? 'button' : undefined} aria-label={interactive ? f.properties.name : undefined}
            onKeyDown={(e) => { if (interactive && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect?.(id, f.properties.name); } }} />
        );
      })}
      {arcs.map((d, i) => <path key={i} d={d} fill="none" stroke="#dcae2f" strokeWidth={2.5} strokeLinecap="round" className="anim-route" />)}
      {Object.keys(statuses).map((id) => {
        const c = centroids.get(id);
        if (!c) return null;
        const st = statuses[id];
        return (
          <g key={id} pointerEvents="none">
            {pulse.includes(id) && <circle cx={c[0]} cy={c[1]} r={4} fill="none" stroke="#dcae2f" strokeWidth={2} className="anim-pulse-ring" />}
            <circle cx={c[0]} cy={c[1]} r={4.5} fill={st === 'completed' ? '#15803d' : st === 'in_progress' ? '#a16207' : '#475569'} stroke="#fff" strokeWidth={1.5} />
          </g>
        );
      })}
    </svg>
  );
}

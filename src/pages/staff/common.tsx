import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useI18n, type Translatable } from '../../lib/i18n';
import { Select } from '../../components/ui';

export type EventRow = { id: string; name: Translatable; description: Translatable; start_at: string; end_at: string; status: string; is_default: boolean };

export function useEvents() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const reload = async () => {
    const { data } = await supabase.from('events').select('*').order('start_at', { ascending: false });
    setEvents((data as EventRow[]) ?? []);
    setLoading(false);
  };
  useEffect(() => { void reload(); }, []);
  return { events, loading, reload };
}

const KEY = 'ajyal.staff.event';
export function useSelectedEvent() {
  const { events, loading, reload } = useEvents();
  const [id, setId] = useState<string | null>(() => localStorage.getItem(KEY));
  useEffect(() => {
    if (loading || !events.length) return;
    if (!id || !events.some((e) => e.id === id)) setId((events.find((e) => e.is_default) ?? events.find((e) => e.status === 'active') ?? events[0]).id);
  }, [events, loading, id]);
  const set = (v: string) => { localStorage.setItem(KEY, v); setId(v); };
  return { events, eventId: id, setEventId: set, event: events.find((e) => e.id === id) ?? null, loading, reload };
}

export function EventPicker({ events, value, onChange }: { events: EventRow[]; value: string | null; onChange: (v: string) => void }) {
  const { t, tr } = useI18n();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-slate-500">{t('select_event')}</span>
      <Select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="!min-h-[38px] !py-1.5 w-auto">
        {events.map((e) => <option key={e.id} value={e.id}>{tr(e.name)}{e.status !== 'active' ? ` (${t(`status_${e.status}` as never)})` : ''}</option>)}
      </Select>
    </label>
  );
}

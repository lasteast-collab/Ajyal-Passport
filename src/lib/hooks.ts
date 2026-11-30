import { useCallback, useEffect, useRef, useState } from 'react';
import { rpc } from './api';
import type { PassportData } from './types';

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await fnRef.current()); } catch (e) { setError(e); } finally { setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reload(); }, deps);
  return { data, error, loading, reload, setData };
}

export function usePassport(eventId?: string | null, studentId?: string | null) {
  return useAsync(() => rpc<PassportData>('get_passport', { p_event_id: eventId ?? null, p_student_id: studentId ?? null }), [eventId, studentId]);
}

/** Supabase table helper that throws on error. */
export async function q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

import { supabase } from './supabase';
import type { StringKey } from './strings';

/** Error carrying a server code ('invalid_code', …) or 'network'. */
export class ApiError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code); }
  get i18nKey(): StringKey | null {
    const k = `err_${this.code}`;
    return k as StringKey;
  }
}

export function isNetworkError(e: unknown) {
  if (e instanceof ApiError) return e.code === 'network';
  const msg = String((e as Error)?.message ?? e);
  return /Failed to fetch|NetworkError|Load failed|network|fetch/i.test(msg) || !navigator.onLine;
}

const KNOWN = /^[a-z_]+$/;

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res;
  try {
    res = await supabase.rpc(fn, args);
  } catch (e) {
    throw new ApiError('network', String(e));
  }
  if (res.error) {
    const msg = res.error.message ?? '';
    if (!res.error.code && isNetworkError(msg)) throw new ApiError('network', msg);
    if (KNOWN.test(msg)) throw new ApiError(msg);
    throw new ApiError('server', msg);
  }
  return res.data as T;
}

/** Translate any error into a user-facing message key or text. */
export function errorText(e: unknown, t: (k: StringKey) => string) {
  if (e instanceof ApiError) {
    const key = `err_${e.code}` as StringKey;
    const s = t(key);
    if (s !== key) return s;
    return e.code === 'server' ? `${t('error_generic')} (${e.message})` : t('error_generic');
  }
  if (isNetworkError(e)) return t('err_network');
  return (e as Error)?.message || t('error_generic');
}

/** Admin Edge Function (account management with the service role). */
export async function adminUsers<T = unknown>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin-users', { body });
  if (error) {
    let detail = error.message;
    try { const ctx = (error as { context?: Response }).context; if (ctx) detail = (await ctx.json()).error ?? detail; } catch { /* ignore */ }
    throw new ApiError(/not found|Failed to send/i.test(detail) ? 'edge_missing' : detail, detail);
  }
  return data as T;
}

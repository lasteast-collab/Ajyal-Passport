// Client for the AJYAL PASSPORT API (Netlify Function at /api/*).
// Offers a small query-builder so screens can read/edit tables; the server
// runs every query under Row Level Security for the signed-in user.
type ApiError = { message: string; code?: string };
type Res<T = unknown> = { data: T | null; error: ApiError | null };
export type SessionUser = { id: string; email?: string };
type Session = { user: SessionUser };

export const isConfigured = true;

async function call<T>(path: string, init: RequestInit = {}): Promise<Res<T>> {
  const res = await fetch(`/api/${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: { 'x-ajyal-client': '1', ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
  });
  // Network failures throw (caught by callers as offline).
  let body: { data?: T; error?: ApiError; user?: SessionUser | null } = {};
  try { body = await res.json(); } catch { body = { error: { message: res.ok ? 'invalid_response' : `http_${res.status}` } }; }
  if (!res.ok || body.error) return { data: null, error: body.error ?? { message: `http_${res.status}` } };
  return { data: (body.data ?? (body as unknown as T)) as T, error: null };
}
const post = <T>(path: string, payload: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(payload ?? {}) });

type Op = 'select' | 'insert' | 'update' | 'delete' | 'upsert';
class Query<T = unknown> implements PromiseLike<Res<T>> {
  private op: Op = 'select';
  private sel = '*';
  private filters: [string, string, unknown][] = [];
  private ord: { col: string; asc: boolean }[] = [];
  private lim?: number;
  private one: 'single' | 'maybe' | null = null;
  private values?: unknown;
  private onConflict?: string;
  constructor(private table: string) {}
  select(s = '*') { this.sel = s; return this; }
  insert(v: unknown) { this.op = 'insert'; this.values = v; return this; }
  update(v: unknown) { this.op = 'update'; this.values = v; return this; }
  upsert(v: unknown, o?: { onConflict?: string }) { this.op = 'upsert'; this.values = v; this.onConflict = o?.onConflict; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: unknown) { this.filters.push(['eq', c, v]); return this; }
  neq(c: string, v: unknown) { this.filters.push(['neq', c, v]); return this; }
  in(c: string, v: unknown[]) { this.filters.push(['in', c, v]); return this; }
  is(c: string, v: null) { this.filters.push(['is', c, v]); return this; }
  order(col: string, o?: { ascending?: boolean }) { this.ord.push({ col, asc: o?.ascending !== false }); return this; }
  limit(n: number) { this.lim = n; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  private async run(): Promise<Res<T>> {
    const r = await post<unknown[]>('table', { table: this.table, op: this.op, select: this.sel, filters: this.filters, order: this.ord, limit: this.lim, values: this.values, onConflict: this.onConflict });
    if (r.error) return { data: null, error: r.error };
    const rows = (r.data ?? []) as unknown[];
    if (this.one) {
      if (this.one === 'single' && rows.length !== 1) return { data: null, error: { message: rows.length ? 'multiple_rows' : 'not_found' } };
      return { data: (rows[0] ?? null) as T, error: null };
    }
    return { data: rows as T, error: null };
  }
  then<A = Res<T>, B = never>(ok?: ((v: Res<T>) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) { return this.run().then(ok, bad); }
}

const listeners = new Set<(event: string, s: Session | null) => void>();

export const backend = {
  auth: {
    async getSession(): Promise<{ data: { session: Session | null } }> {
      const r = await call<{ user: SessionUser | null }>('auth/session');
      const user = (r.data as unknown as { user: SessionUser | null } | null)?.user ?? null;
      return { data: { session: user ? { user } : null } };
    },
    onAuthStateChange(cb: (event: string, s: Session | null) => void) {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => { listeners.delete(cb); } } } };
    },
    async signIn(username: string, password: string, accessCode?: string): Promise<Res<Session>> {
      const r = await post<{ user: SessionUser }>('auth/login', { username, password, access_code: accessCode ?? '' });
      if (r.error) return { data: null, error: r.error };
      const s: Session = { user: (r.data as unknown as { user: SessionUser }).user };
      listeners.forEach((l) => l('SIGNED_IN', s));
      return { data: s, error: null };
    },
    /** Classrooms for student self sign-in (public). */
    async classes(): Promise<Res<{ enabled: boolean; access_code_required: boolean; classes: { id: string; name: string; grade: string | null }[] }>> {
      return call('auth/classes');
    },
    /** Student self sign-in with name + classroom (no password). */
    async studentSignIn(firstName: string, lastName: string, classId: string, accessCode?: string): Promise<Res<Session & { created: boolean }>> {
      const r = await post<{ user: SessionUser; created: boolean }>('auth/student', { first_name: firstName, last_name: lastName, class_id: classId, access_code: accessCode ?? '' });
      if (r.error) return { data: null, error: r.error };
      const body = r.data as unknown as { user: SessionUser; created: boolean };
      const s: Session = { user: body.user };
      listeners.forEach((l) => l('SIGNED_IN', s));
      return { data: { ...s, created: body.created }, error: null };
    },
    async signOut() {
      await post('auth/logout', {}).catch(() => undefined);
      listeners.forEach((l) => l('SIGNED_OUT', null));
      return { error: null };
    },
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: <T = any>(table: string) => new Query<T>(table),
  rpc: <T = unknown>(fn: string, args: Record<string, unknown> = {}) => post<T>(`rpc/${fn}`, args),
  adminUsers: <T = unknown>(body: Record<string, unknown>) => post<T>('admin-users', body),
  async upload(file: File, bucket = 'media'): Promise<string> {
    const r = await call<{ url: string }>(`upload?bucket=${encodeURIComponent(bucket)}&name=${encodeURIComponent(file.name)}`,
      { method: 'POST', body: file, headers: { 'content-type': file.type || 'application/octet-stream' } });
    if (r.error) throw new Error(r.error.message);
    return r.data!.url;
  },
};

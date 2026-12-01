// Minimal database interface so the API runs on Netlify Database (pg pool)
// in production and on an embedded PostgreSQL in tests.
export interface DbClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  release(): void;
}
export interface DbPool { connect(): Promise<DbClient> }

/** Run `fn` in a transaction as the given user (Row Level Security applies). */
export async function asUser<T>(pool: DbPool, uid: string | null, fn: (c: DbClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await c.query(uid ? 'set local role authenticated' : 'set local role anon');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Run `fn` in a transaction as the database owner (server-only operations). */
export async function asOwner<T>(pool: DbPool, fn: (c: DbClient) => Promise<T>, uid: string | null = null): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    if (uid) await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

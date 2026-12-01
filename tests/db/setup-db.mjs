// Shared test database: an embedded PostgreSQL (PGlite) with every Netlify
// Database migration applied, exactly in the order Netlify applies them.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'netlify', 'database', 'migrations');

/** @param {{ demoUsers?: boolean }} [opts] include the demo-accounts migration (default false) */
export async function createTestDb(opts = {}) {
  const db = new PGlite();
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) {
    if (!opts.demoUsers && f.includes('demo_users')) continue;
    try { await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8')); }
    catch (e) { throw new Error(`migration ${f} failed: ${e.message}`); }
  }
  return db;
}

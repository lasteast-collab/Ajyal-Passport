// A small, safe subset of PostgREST: lets the admin and teacher screens read
// and edit tables with the same query style as before. Every query runs as
// the `authenticated` role with the caller's id set, so Row Level Security
// in the database decides which rows are visible or writable.
import type { DbClient } from './db';

type Meta = {
  columns: Map<string, Map<string, { type: string; udt: string }>>;
  pks: Map<string, string[]>;
  fks: { tbl: string; col: string; ref: string; refCol: string }[];
};
let meta: Meta | null = null;

export async function loadMeta(c: DbClient): Promise<Meta> {
  if (meta) return meta;
  const cols = await c.query(`select table_name, column_name, data_type, udt_name from information_schema.columns where table_schema = 'public'`);
  const pk = await c.query(`select cl.relname as tbl, a.attname as col from pg_constraint k join pg_class cl on cl.oid = k.conrelid
     join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
     where k.contype = 'p' and k.connamespace = 'public'::regnamespace`);
  const fk = await c.query(`select cl.relname as tbl, a.attname as col, rcl.relname as ref, ra.attname as ref_col
     from pg_constraint k join pg_class cl on cl.oid = k.conrelid join pg_class rcl on rcl.oid = k.confrelid
     join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     join pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[1]
     where k.contype = 'f' and k.connamespace = 'public'::regnamespace and rcl.relnamespace = 'public'::regnamespace and array_length(k.conkey, 1) = 1
     order by k.conname`);
  const m: Meta = { columns: new Map(), pks: new Map(), fks: [] };
  for (const r of cols.rows) {
    if (!m.columns.has(r.table_name)) m.columns.set(r.table_name, new Map());
    m.columns.get(r.table_name)!.set(r.column_name, { type: r.data_type, udt: r.udt_name });
  }
  for (const r of pk.rows) m.pks.set(r.tbl, [...(m.pks.get(r.tbl) ?? []), r.col]);
  m.fks = fk.rows.map((r: Record<string, string>) => ({ tbl: r.tbl, col: r.col, ref: r.ref, refCol: r.ref_col }));
  meta = m;
  return m;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const ident = (s: string) => { if (!IDENT.test(s)) throw new RestError(`invalid identifier: ${s}`); return `"${s}"`; };
export class RestError extends Error { status = 400; }

type Node = { kind: 'star' } | { kind: 'col'; name: string } | { kind: 'embed'; name: string; alias: string; children: Node[] };

/** Parse PostgREST-style select strings: "*, alias:table(col, nested(col))". */
export function parseSelect(s: string): Node[] {
  const out: Node[] = [];
  let depth = 0, cur = '';
  const items: string[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { items.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) items.push(cur);
  for (const it of items) {
    if (it === '*') { out.push({ kind: 'star' }); continue; }
    const m = it.match(/^(?:([a-z_][a-z0-9_]*):)?([a-z_][a-z0-9_]*)(?:\((.*)\))?$/);
    if (!m) throw new RestError(`invalid select: ${it}`);
    if (m[3] !== undefined) out.push({ kind: 'embed', alias: m[1] ?? m[2], name: m[2], children: parseSelect(m[3] || '*') });
    else out.push({ kind: 'col', name: m[2] });
  }
  return out;
}

function projection(m: Meta, table: string, alias: string, nodes: Node[], depth = 0): string {
  if (depth > 4) throw new RestError('select nested too deeply');
  const cols = m.columns.get(table);
  if (!cols) throw new RestError(`unknown table: ${table}`);
  const parts: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'star') parts.push(`${alias}.*`);
    else if (n.kind === 'col') { if (!cols.has(n.name)) throw new RestError(`unknown column ${table}.${n.name}`); parts.push(`${alias}.${ident(n.name)}`); }
    else {
      if (!m.columns.has(n.name)) throw new RestError(`unknown table: ${n.name}`);
      const sub = `t${depth + 1}`;
      const inner = projection(m, n.name, sub, n.children, depth + 1);
      const toOne = m.fks.find((f) => f.tbl === table && f.ref === n.name);
      const toMany = m.fks.find((f) => f.tbl === n.name && f.ref === table);
      if (toOne) {
        parts.push(`(select to_jsonb(s) from (select ${inner} from public.${ident(n.name)} ${sub} where ${sub}.${ident(toOne.refCol)} = ${alias}.${ident(toOne.col)} limit 1) s) as ${ident(n.alias)}`);
      } else if (toMany) {
        parts.push(`coalesce((select jsonb_agg(s) from (select ${inner} from public.${ident(n.name)} ${sub} where ${sub}.${ident(toMany.col)} = ${alias}.${ident(toMany.refCol)}) s), '[]'::jsonb) as ${ident(n.alias)}`);
      } else throw new RestError(`no relationship between ${table} and ${n.name}`);
    }
  }
  return parts.join(', ') || `${alias}.*`;
}

export type Filter = [op: 'eq' | 'neq' | 'in' | 'is', col: string, val: unknown];
export type TableRequest = {
  table: string; op: 'select' | 'insert' | 'update' | 'delete' | 'upsert';
  select?: string; filters?: Filter[]; order?: { col: string; asc: boolean }[]; limit?: number;
  values?: Record<string, unknown> | Record<string, unknown>[]; onConflict?: string;
};

function encode(m: Meta, table: string, col: string, v: unknown, params: unknown[]) {
  const info = m.columns.get(table)?.get(col);
  if (!info) throw new RestError(`unknown column ${table}.${col}`);
  if (info.type === 'jsonb' || info.type === 'json') { params.push(v === null || v === undefined ? null : JSON.stringify(v)); return `$${params.length}::jsonb`; }
  params.push(v);
  return `$${params.length}`;
}

function where(m: Meta, table: string, filters: Filter[] = [], params: unknown[]) {
  const w = filters.map(([op, col, val]) => {
    const c = `t0.${ident(col)}`;
    if (!m.columns.get(table)?.has(col)) throw new RestError(`unknown column ${table}.${col}`);
    if (op === 'eq') return `${c} = ${encode(m, table, col, val, params)}`;
    if (op === 'neq') return `${c} is distinct from ${encode(m, table, col, val, params)}`;
    if (op === 'is') return val === null ? `${c} is null` : `${c} is not null`;
    if (op === 'in') { params.push(val); return `${c} = any($${params.length})`; }
    throw new RestError(`unsupported filter ${op}`);
  });
  return w.length ? ` where ${w.join(' and ')}` : '';
}

/** Columns the current role may read — writes return only these, so tables with
 *  column-level grants (e.g. app_settings, whose access-code hash is hidden) can be edited. */
async function returning(c: DbClient, table: string) {
  const cols = (await c.query(
    `select a.attname from pg_attribute a where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped
       and has_column_privilege(a.attrelid, a.attnum, 'SELECT') order by a.attnum`, [`public.${table}`])).rows.map((x: { attname: string }) => `t0.${ident(x.attname)}`);
  return cols.length ? cols.join(', ') : 'null';
}

export async function runTable(c: DbClient, m: Meta, r: TableRequest): Promise<unknown[]> {
  if (!m.columns.has(r.table)) throw new RestError(`unknown table: ${r.table}`);
  const T = `public.${ident(r.table)}`;
  const params: unknown[] = [];
  const proj = projection(m, r.table, 't0', parseSelect(r.select || '*'));

  if (r.op === 'select') {
    const order = (r.order ?? []).map((o) => `t0.${ident(o.col)} ${o.asc ? 'asc' : 'desc'}`).join(', ');
    const limit = r.limit ? ` limit ${Math.min(Math.max(1, Math.floor(r.limit)), 5000)}` : ' limit 5000';
    const sql = `select ${proj} from ${T} t0${where(m, r.table, r.filters, params)}${order ? ` order by ${order}` : ''}${limit}`;
    return (await c.query(sql, params)).rows;
  }

  const rows = Array.isArray(r.values) ? r.values : r.values ? [r.values] : [];
  if (r.op === 'insert' || r.op === 'upsert') {
    if (!rows.length) return [];
    const cols = [...new Set(rows.flatMap((x) => Object.keys(x)))];
    const values = rows.map((row) => `(${cols.map((col) => (col in row ? encode(m, r.table, col, row[col], params) : 'default')).join(', ')})`).join(', ');
    let sql = `insert into ${T} as t0 (${cols.map(ident).join(', ')}) values ${values}`;
    if (r.op === 'upsert') {
      const target = r.onConflict ? r.onConflict.split(',').map((x) => x.trim()) : m.pks.get(r.table) ?? [];
      const upd = cols.filter((col) => !target.includes(col));
      sql += ` on conflict (${target.map(ident).join(', ')}) do ${upd.length ? `update set ${upd.map((col) => `${ident(col)} = excluded.${ident(col)}`).join(', ')}` : 'nothing'}`;
    }
    return (await c.query(`with t0 as (${sql} returning ${await returning(c, r.table)}) select ${proj} from t0`, params)).rows;
  }

  if (!r.filters?.length) throw new RestError('update/delete require a filter');
  if (r.op === 'update') {
    const sets = Object.entries(rows[0] ?? {}).map(([col, v]) => `${ident(col)} = ${encode(m, r.table, col, v, params)}`);
    if (!sets.length) return [];
    const w = where(m, r.table, r.filters, params);
    return (await c.query(`update ${T} t0 set ${sets.join(', ')}${w} returning ${await returning(c, r.table)}`, params)).rows;
  }
  if (r.op === 'delete') {
    const w = where(m, r.table, r.filters, params);
    return (await c.query(`delete from ${T} t0${w} returning ${await returning(c, r.table)}`, params)).rows;
  }
  throw new RestError(`unsupported operation ${r.op}`);
}

// Passwords (scrypt) and signed session tokens. No external services.
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number; maxmem?: number }) => Promise<Buffer>;

/** Format: scrypt$N$r$p$saltB64$hashB64 (same as scripts/build-seed.mjs). */
export async function hashPassword(pw: string): Promise<string> {
  const N = 16384, r = 8, p = 1;
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, n, r, p, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const got = await scrypt(pw, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export const SESSION_COOKIE = 'ajyal_session';
export const SESSION_HOURS = 12;

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function signSession(uid: string, secret: string, now = Date.now()) {
  const body = b64url(JSON.stringify({ uid, iat: now, exp: now + SESSION_HOURS * 3600_000 }));
  const sig = b64url(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifySession(token: string | undefined, secret: string, now = Date.now()): { uid: string; iat: number } | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = b64url(createHmac('sha256', secret).update(body).digest());
  if (sig.length !== expect.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (typeof p.uid !== 'string' || typeof p.exp !== 'number' || p.exp < now) return null;
    return { uid: p.uid, iat: p.iat };
  } catch { return null; }
}

/** Readable temporary passwords for printed login cards. */
const WORDS = ['Globe', 'Atlas', 'Compass', 'Voyage', 'Harbor', 'Summit', 'Island', 'Ocean', 'Comet', 'Planet', 'Desert', 'Forest', 'Canyon', 'Galaxy', 'Glacier', 'Lagoon'];
export function tempPassword() {
  const b = randomBytes(4);
  return `${WORDS[b[0] % WORDS.length]}-${1000 + (b.readUInt16BE(1) % 9000)}${'abcdefghjkmnpqrstuvwxyz'[b[3] % 23]}`;
}

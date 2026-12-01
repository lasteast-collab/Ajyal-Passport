// Netlify Function: the whole AJYAL PASSPORT API under /api/*.
import type { Config } from '@netlify/functions';
import { getDatabase } from '@netlify/database';
import { getStore } from '@netlify/blobs';
import { createApi } from '../../server/api';

let handler: ((req: Request) => Promise<Response>) | null = null;

export default async (req: Request) => {
  handler ??= createApi({
    pool: getDatabase().pool as never,
    blobs: () => getStore({ name: 'ajyal-media', consistency: 'strong' }) as never,
    loginDomain: process.env.LOGIN_EMAIL_DOMAIN,
    sessionSecret: process.env.SESSION_SECRET,
  });
  return handler(req);
};

export const config: Config = { path: '/api/*' };

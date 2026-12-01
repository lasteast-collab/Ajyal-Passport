import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
type Session = { user: { id: string; email?: string } };
import { backend, isConfigured } from './backend';
import { ApiError } from './api';
import type { Profile } from './types';

type AuthState = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (username: string, password: string, accessCode?: string) => Promise<'ok' | 'bad_credentials' | 'bad_access_code' | 'inactive'>;
  studentSignIn: (firstName: string, lastName: string, classId: string, accessCode?: string) => Promise<'ok' | 'bad_access_code' | 'inactive'>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};
const AuthContext = createContext<AuthState | null>(null);

async function loadProfile(userId: string): Promise<Profile | null> {
  const { data } = await backend.from('profiles').select('*').eq('id', userId).maybeSingle();
  return (data as Profile) ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isConfigured) { setLoading(false); return; }
    backend.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) setProfile(await loadProfile(data.session.user.id));
      setLoading(false);
    }).catch(() => setLoading(false));
    const { data: sub } = backend.auth.onAuthStateChange(async (_evt, s) => {
      setSession(s);
      setProfile(s ? await loadProfile(s.user.id) : null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signIn: AuthState['signIn'] = useCallback(async (username, password, accessCode) => {
    const { data, error } = await backend.auth.signIn(username, password, accessCode);
    if (error || !data) {
      const m = error?.message ?? '';
      if (m === 'bad_access_code') return 'bad_access_code';
      if (m === 'account_inactive') return 'inactive';
      if (m === 'rate_limited') throw new ApiError('rate_limited');
      if (m === 'invalid_credentials') return 'bad_credentials';
      throw new ApiError(/^http_|invalid_response/.test(m) ? 'network' : 'server', m);
    }
    setSession(data);
    const p = await loadProfile(data.user.id);
    if (!p || !p.is_active) { await backend.auth.signOut(); return 'inactive'; }
    setProfile(p);
    return 'ok';
  }, []);

  const studentSignIn: AuthState['studentSignIn'] = useCallback(async (firstName, lastName, classId, accessCode) => {
    const { data, error } = await backend.auth.studentSignIn(firstName, lastName, classId, accessCode);
    if (error || !data) {
      const m = error?.message ?? '';
      if (m === 'bad_access_code') return 'bad_access_code';
      if (m === 'account_inactive') return 'inactive';
      if (['rate_limited', 'invalid_name', 'class_required', 'self_signin_disabled'].includes(m)) throw new ApiError(m);
      throw new ApiError(/^http_|invalid_response/.test(m) ? 'network' : 'server', m);
    }
    setSession(data);
    const p = await loadProfile(data.user.id);
    if (!p || !p.is_active) { await backend.auth.signOut(); return 'inactive'; }
    setProfile(p);
    return 'ok';
  }, []);

  const signOut = useCallback(async () => {
    await backend.auth.signOut();
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session) setProfile(await loadProfile(session.user.id));
  }, [session]);

  return <AuthContext.Provider value={{ session, profile, loading, signIn, studentSignIn, signOut, refreshProfile }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside provider');
  return ctx;
}

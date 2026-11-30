import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, loginEmail, isConfigured } from './supabase';
import { rpc } from './api';
import type { Profile } from './types';

type AuthState = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (username: string, password: string, accessCode?: string) => Promise<'ok' | 'bad_credentials' | 'bad_access_code' | 'inactive'>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};
const AuthContext = createContext<AuthState | null>(null);

async function loadProfile(userId: string): Promise<Profile | null> {
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  return (data as Profile) ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isConfigured) { setLoading(false); return; }
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) setProfile(await loadProfile(data.session.user.id));
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(async (_evt, s) => {
      setSession(s);
      setProfile(s ? await loadProfile(s.user.id) : null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signIn: AuthState['signIn'] = useCallback(async (username, password, accessCode) => {
    const codeOk = await rpc<boolean>('verify_access_code', { p_code: accessCode ?? '' });
    if (!codeOk) return 'bad_access_code';
    const { data, error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
    if (error || !data.session) return /banned/i.test(error?.message ?? '') ? 'inactive' : 'bad_credentials';
    const p = await loadProfile(data.session.user.id);
    if (!p || !p.is_active) { await supabase.auth.signOut(); return 'inactive'; }
    setProfile(p);
    return 'ok';
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session) setProfile(await loadProfile(session.user.id));
  }, [session]);

  return <AuthContext.Provider value={{ session, profile, loading, signIn, signOut, refreshProfile }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside provider');
  return ctx;
}

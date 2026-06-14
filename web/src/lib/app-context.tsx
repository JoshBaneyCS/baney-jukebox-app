import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type PublicConfig, type SessionState } from './api';

interface AppState {
  config: PublicConfig | null;
  session: SessionState | null;
  loading: boolean;
  error: string | null;
  refreshConfig: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshConfig = useCallback(async () => {
    setConfig(await api.getConfig());
  }, []);
  const refreshSession = useCallback(async () => {
    setSession(await api.getSession());
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await Promise.all([refreshConfig(), refreshSession()]);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load.');
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshConfig, refreshSession]);

  return (
    <Ctx.Provider value={{ config, session, loading, error, refreshConfig, refreshSession }}>
      {children}
    </Ctx.Provider>
  );
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

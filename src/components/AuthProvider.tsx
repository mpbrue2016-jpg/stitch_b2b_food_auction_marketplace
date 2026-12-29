'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getIsSupabaseConfigured,
  isSupabaseConfigured,
  resolveClientSupabase,
  supabase,
} from '@/lib/supabase';
import { clearCadastroDraft } from '@/lib/cadastro-draft';
import { clearClientCartOnly } from '@/lib/cart-store';
import type { UserProfile } from '@/lib/types';

export const SESSION_CLEARED_EVENT = 'varejista-session-cleared';

export function clearClientSessionArtifacts(): void {
  clearCadastroDraft();
  clearClientCartOnly();
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && (k.startsWith('varejista_online_') || k.startsWith('pix_charge_'))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.sessionStorage.removeItem(k);
    }
    window.dispatchEvent(new Event(SESSION_CLEARED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export interface NotificationItem {
  id: string;
  titulo: string;
  mensagem: string;
  canal: string;
  lido: boolean;
  created_at: string;
}

export interface UserDocumentItem {
  id: string;
  tipo_documento: string;
  nome_arquivo: string;
  storage_path: string;
  status_validacao: string;
  created_at: string;
}

interface AuthContextValue {
  user: { id: string; email?: string } | null;
  profile: UserProfile | null;
  notifications: NotificationItem[];
  documents: UserDocumentItem[];
  loading: boolean;
  isConfigured: boolean;
  refreshProfile: () => Promise<void>;
  markNotificationRead: (notificationId?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  profile: null,
  notifications: [],
  documents: [],
  loading: true,
  isConfigured: false,
  refreshProfile: async () => {},
  markNotificationRead: async () => {},
  signOut: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [documents, setDocuments] = useState<UserDocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isConfigured, setIsConfigured] = useState(isSupabaseConfigured);

  const refreshProfile = useCallback(async () => {
    const { configured, client } = await resolveClientSupabase();
    setIsConfigured(configured);
    if (!configured) {
      setUser(null);
      setProfile(null);
      setNotifications([]);
      setDocuments([]);
      setLoading(false);
      return;
    }

    try {
      const {
        data: { session },
      } = await client.auth.getSession();

      if (!session?.user) {
        setUser(null);
        setProfile(null);
        setNotifications([]);
        setDocuments([]);
        setLoading(false);
        return;
      }

      setUser({ id: session.user.id, email: session.user.email });

      const res = await fetch('/api/auth/perfil', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setProfile(data.profile || null);
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        setDocuments(Array.isArray(data.documents) ? data.documents : []);
      } else {
        setProfile(null);
        setNotifications([]);
        setDocuments([]);
      }
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const markNotificationRead = useCallback(async (notificationId?: string) => {
    if (!getIsSupabaseConfigured()) return;
    try {
      const res = await fetch('/api/notificacoes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          notificationId ? { notificationId } : { markAll: true }
        ),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.notifications)) {
          setNotifications(data.notifications);
        }
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | null = null;

    resolveClientSupabase().then(({ configured, client }) => {
      if (!active) return;
      setIsConfigured(configured);
      refreshProfile();
      if (!configured) return;

      const sub = client.auth.onAuthStateChange(() => {
        refreshProfile();
      });
      subscription = sub.data.subscription;
    });

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [refreshProfile]);

  const signOut = useCallback(async () => {
    try {
      const { configured, client } = await resolveClientSupabase();
      if (configured) {
        await client.auth.signOut({ scope: 'local' });
      } else if (getIsSupabaseConfigured()) {
        await supabase.auth.signOut({ scope: 'local' });
      }
    } catch {
      // ignore network errors on signOut
    } finally {
      setUser(null);
      setProfile(null);
      setNotifications([]);
      setDocuments([]);
      clearClientSessionArtifacts();
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        notifications,
        documents,
        loading,
        isConfigured,
        refreshProfile,
        markNotificationRead,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

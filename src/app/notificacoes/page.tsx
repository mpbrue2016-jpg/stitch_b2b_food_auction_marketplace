'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';

export default function NotificacoesPage() {
  const { user, notifications, loading: authLoading, markNotificationRead } = useAuth();
  const { isDemoMode } = useEnvironment();
  const [filter, setFilter] = useState<'todas' | 'nao_lidas'>('todas');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const visibleNotifications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifications.filter((n) => {
      if (filter === 'nao_lidas' && n.lido) return false;
      if (q && !n.titulo.toLowerCase().includes(q) && !n.mensagem.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [notifications, filter, search]);

  const unreadCount = notifications.filter((n) => !n.lido).length;

  const handleMarkOne = async (id: string) => {
    setBusyId(id);
    await markNotificationRead(id);
    setBusyId(null);
  };

  const handleMarkAll = async () => {
    setBusyId('all');
    await markNotificationRead();
    setBusyId(null);
  };

  if (!authLoading && !user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4">
          <span className="material-symbols-outlined text-primary text-4xl">notifications</span>
          <h1 className="text-xl font-extrabold text-on-surface">Central de Notificações</h1>
          <p className="text-xs text-on-surface-variant">
            {isDemoMode
              ? 'Entre com sua conta oficial para acompanhar alertas de lances, propostas, pedidos e agendamentos de doca.'
              : 'Autentique-se para visualizar suas notificações operacionais.'}
          </p>
          <Link
            href="/login?redirect=/notificacoes"
            className="inline-flex px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl"
          >
            Entrar na Conta
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface flex items-center gap-2">
            <span>Central de Notificações</span>
            {unreadCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed text-xs font-extrabold">
                {unreadCount} {unreadCount === 1 ? 'não lida' : 'não lidas'}
              </span>
            )}
          </h1>
          <p className="text-xs text-on-surface-variant">
            Alertas de lances superados, propostas comerciais, liquidações e agendamento de docas.
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={busyId === 'all'}
            onClick={() => void handleMarkAll()}
            className="px-4 py-2 bg-primary hover:bg-primary-container text-white text-xs font-bold rounded-xl disabled:opacity-50"
          >
            {busyId === 'all' ? 'Atualizando...' : 'Marcar todas como lidas'}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter('todas')}
            className={`px-3.5 py-1.5 rounded-xl font-bold ${
              filter === 'todas'
                ? 'bg-primary text-white'
                : 'bg-surface-container text-on-surface-variant'
            }`}
          >
            Todas ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('nao_lidas')}
            className={`px-3.5 py-1.5 rounded-xl font-bold ${
              filter === 'nao_lidas'
                ? 'bg-primary text-white'
                : 'bg-surface-container text-on-surface-variant'
            }`}
          >
            Não lidas ({unreadCount})
          </button>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filtrar por título ou pedido..."
          className="w-full sm:w-64 bg-surface-container-lowest px-3 py-2 rounded-xl border border-outline-variant/30"
        />
      </div>

      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-sm divide-y divide-surface-container text-xs">
        {visibleNotifications.length === 0 ? (
          <div className="p-10 text-center text-on-surface-variant">
            Nenhuma notificação encontrada para o filtro selecionado.
          </div>
        ) : (
          visibleNotifications.map((notif) => (
            <div
              key={notif.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                notif.lido ? 'bg-surface-container-lowest' : 'bg-primary-fixed/15'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {!notif.lido && <span className="w-2 h-2 rounded-full bg-tertiary shrink-0" />}
                  <strong className="font-bold text-on-surface">{notif.titulo}</strong>
                  <span className="text-[10px] text-outline font-mono">
                    {new Date(notif.created_at).toLocaleString('pt-BR')}
                  </span>
                </div>
                <p className="text-on-surface-variant">{notif.mensagem}</p>
              </div>
              {!notif.lido && (
                <button
                  type="button"
                  disabled={busyId === notif.id}
                  onClick={() => void handleMarkOne(notif.id)}
                  className="px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high font-bold text-primary shrink-0 disabled:opacity-50"
                >
                  {busyId === notif.id ? '...' : 'Marcar como lida'}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

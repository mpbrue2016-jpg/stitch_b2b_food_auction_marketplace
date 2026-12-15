'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { DemoBadge } from '@/components/DemoBadge';
import { generateFinancialSummary } from '@/lib/commission-engine';
import type { EscrowOrder } from '@/lib/types';

export default function CarteiraPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { isDemoMode, sandbox } = useEnvironment();
  const [orders, setOrders] = useState<EscrowOrder[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isDemoMode) {
      setOrders(sandbox.simulatedOrders);
      setLoading(false);
      return;
    }
    if (authLoading) return;
    if (!user) {
      setOrders([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    fetch('/api/pedidos?env=original', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setOrders(Array.isArray(data?.orders) ? data.orders : []);
      })
      .catch(() => { })
      .finally(() => setLoading(false));
  }, [isDemoMode, sandbox.simulatedOrders, user, authLoading]);

  if (!isDemoMode && !authLoading && !user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4">
          <span className="material-symbols-outlined text-primary text-4xl">account_balance_wallet</span>
          <h1 className="text-xl font-extrabold text-on-surface">Carteira &amp; Extrato Escrow</h1>
          <p className="text-xs text-on-surface-variant">
            Entre com sua conta oficial para acompanhar saldos em custódia, repasses liquidados e comissões.
          </p>
          <Link
            href="/login?redirect=/carteira"
            className="inline-flex px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl"
          >
            Entrar na Conta
          </Link>
        </div>
      </div>
    );
  }

  const summary = generateFinancialSummary(orders);
  const awaitingPayment = orders
    .filter((o) => o.statusPagamento === 'aguardando_pagamento')
    .reduce((acc, o) => acc + o.valorTotalArremate, 0);
  const inCustodyNet = orders
    .filter((o) => o.statusPagamento === 'em_custodia_escrow' || o.statusPagamento === 'em_disputa')
    .reduce((acc, o) => acc + o.valorRepasseLiquidoFornecedor, 0);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container pb-4">
        <div>
          <div className="flex items-center gap-2">
            {isDemoMode && <DemoBadge compact />}
            <span className="text-[11px] font-bold uppercase text-secondary">
              Conciliação Financeira &amp; Custódia Escrow
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface mt-1">
            Carteira &amp; Extrato de Repasses
          </h1>
          <p className="text-xs text-on-surface-variant">
            {profile?.role === 'fornecedor'
              ? 'Acompanhe valores em custódia, deduções de comissão e repasses líquidos D+0.'
              : 'Visão consolidada de pagamentos Escrow, valores em custódia e liquidações.'}
          </p>
        </div>
        <Link
          href="/pedidos"
          className="px-4 py-2 bg-primary text-white text-xs font-bold rounded-xl"
        >
          Ir para Pedidos &amp; Docas
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Em Custódia Escrow
          </span>
          <strong className="text-2xl font-extrabold text-primary block">
            R$ {summary.totalEmCustodiaEscrow.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">
            Líquido fornecedor: R$ {inCustodyNet.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </span>
        </div>

        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Repasses Liquidados D+0
          </span>
          <strong className="text-2xl font-extrabold text-secondary block">
            R$ {summary.totalRepassesFornecedores.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">
            Take-rate médio: {summary.takeRateMedioEfetivo}%
          </span>
        </div>

        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Aguardando Pagamento
          </span>
          <strong className="text-2xl font-extrabold text-on-surface block">
            R$ {awaitingPayment.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">Ordens pendentes de confirmação</span>
        </div>

        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Comissões Retidas
          </span>
          <strong className="text-2xl font-extrabold text-on-surface block">
            R$ {summary.receitaTotalComissoes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">{summary.quantidadeTransacoes} transação(ões)</span>
        </div>
      </div>

      <div className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs">
        <h2 className="font-extrabold text-base text-on-surface border-b border-surface-container pb-3">
          Movimentações e Lançamentos
        </h2>
        {loading ? (
          <p className="py-6 text-center text-on-surface-variant">Carregando lançamentos...</p>
        ) : orders.length === 0 ? (
          <p className="py-6 text-center text-on-surface-variant">
            Nenhuma transação financeira registrada até o momento.
          </p>
        ) : (
                    <>
                      <div className="md:hidden space-y-3">
                        {orders.map((order) => (
                          <div
                            key={order.id}
                            className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/25 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-primary">{order.codigoPedido}</span>
                              <span className="px-2 py-0.5 rounded bg-surface-container font-bold uppercase text-[10px]">
                                {order.statusPagamento}
                              </span>
                            </div>
                            <p className="font-bold text-on-surface">{order.tituloLote}</p>
                            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                              <div>
                                <span className="text-on-surface-variant block">Valor Bruto</span>
                                <strong className="text-on-surface">
                                  R$ {order.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </strong>
                              </div>
                              <div>
                                <span className="text-on-surface-variant block">Repasse Líquido</span>
                                <strong className="text-secondary">
                                  R$ {order.valorRepasseLiquidoFornecedor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </strong>
                              </div>
                            </div>
                            <p className="text-[11px] text-on-surface-variant">
                              Comissão: {order.percentualComissao}% (R${' '}
                              {order.valorComissaoPlataforma.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left">
                          <thead>
                            <tr className="border-b border-surface-container text-[10px] font-bold uppercase text-on-surface-variant">
                              <th className="p-3">Pedido</th>
                              <th className="p-3">Lote</th>
                              <th className="p-3">Bruto</th>
                              <th className="p-3">Comissão</th>
                              <th className="p-3">Líquido Fornecedor</th>
                              <th className="p-3">Status</th>
                            </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-container">
                      {orders.map((order) => (
                        <tr key={order.id}>
                          <td className="p-3 font-mono font-bold text-primary">{order.codigoPedido}</td>
                          <td className="p-3 font-semibold text-on-surface">{order.tituloLote}</td>
                          <td className="p-3 font-bold">
                            R$ {order.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-3 text-on-surface-variant">
                            {order.percentualComissao}% (R${' '}
                            {order.valorComissaoPlataforma.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})
                          </td>
                          <td className="p-3 font-bold text-secondary">
                            R$ {order.valorRepasseLiquidoFornecedor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-3 font-bold uppercase text-[10px]">{order.statusPagamento}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
            </div>
            </>
        )}
          </div>
    </div>
      );
}

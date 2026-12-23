'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { DemoBadge } from '@/components/DemoBadge';
import { generateFinancialSummary } from '@/lib/commission-engine';
import type { EscrowOrder, FiscalDocument } from '@/lib/types';

export default function RelatoriosPage() {
  const { user, loading: authLoading } = useAuth();
  const { isDemoMode, sandbox } = useEnvironment();
  const [orders, setOrders] = useState<EscrowOrder[]>([]);
  const [fiscalDocs, setFiscalDocs] = useState<FiscalDocument[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isDemoMode) {
      setOrders(sandbox.simulatedOrders);
      setFiscalDocs([]);
      setLoading(false);
      return;
    }
    if (authLoading) return;
    if (!user) {
      setOrders([]);
      setFiscalDocs([]);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    Promise.all([
      fetch('/api/pedidos?env=original', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/fiscal?env=original', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([pData, fData]) => {
        if (!active) return;
        setOrders(Array.isArray(pData?.orders) ? pData.orders : []);
        setFiscalDocs(Array.isArray(fData?.documents) ? fData.documents : []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isDemoMode, sandbox.simulatedOrders, user, authLoading]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'todos') return orders;
    return orders.filter((o) => o.statusPagamento === statusFilter);
  }, [orders, statusFilter]);

  const summary = useMemo(() => generateFinancialSummary(filteredOrders), [filteredOrders]);

  const handleExportCsv = () => {
    const header = [
      'Codigo Pedido',
      'Lote',
      'Comprador',
      'Fornecedor',
      'Valor Bruto',
      'Comissao (%)',
      'Valor Comissao',
      'Liquido Fornecedor',
      'Status Pagamento',
      'Status Logistica',
      'Data Criacao',
    ];
    const rows = filteredOrders.map((o) => [
      o.codigoPedido,
      `"${o.tituloLote.replace(/"/g, '""')}"`,
      `"${o.compradorNome.replace(/"/g, '""')}"`,
      `"${o.fornecedorNome.replace(/"/g, '""')}"`,
      o.valorTotalArremate.toFixed(2),
      o.percentualComissao.toFixed(2),
      o.valorComissaoPlataforma.toFixed(2),
      o.valorRepasseLiquidoFornecedor.toFixed(2),
      o.statusPagamento,
      o.statusLogistica,
      o.criadoEm,
    ]);
    const csv = [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorio-varejista-online-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!isDemoMode && !authLoading && !user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4">
          <span className="material-symbols-outlined text-primary text-4xl">analytics</span>
          <h1 className="text-xl font-extrabold text-on-surface">
            Relatórios Gerenciais e Fiscais
          </h1>
          <p className="text-xs text-on-surface-variant">
            Autentique-se para consultar e exportar seus relatórios financeiros e documentos fiscais (NF-e / DANFE).
          </p>
          <Link
            href="/login?redirect=/relatorios"
            className="inline-flex px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl"
          >
            Entrar na Conta
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container pb-4">
        <div>
          <div className="flex items-center gap-2">
            {isDemoMode && <DemoBadge compact />}
            <span className="text-[11px] font-bold uppercase text-primary">
              Inteligência Financeira &amp; Compliance Fiscal
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface mt-1">
            Relatórios Gerenciais &amp; NF-e
          </h1>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredOrders.length === 0}
          className="px-4 py-2.5 bg-primary hover:bg-primary-container text-white text-xs font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[16px]">download</span>
          <span>Exportar CSV ({filteredOrders.length})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Volume Liquidado (D+0)
          </span>
          <strong className="text-2xl font-extrabold text-primary block">
            R$ {summary.gmvTotalTransacionado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">{summary.quantidadeTransacoes} pedido(s)</span>
        </div>

        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Comissões Apuradas
          </span>
          <strong className="text-2xl font-extrabold text-secondary block">
            R$ {summary.receitaTotalComissoes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">Take-rate médio: {summary.takeRateMedioEfetivo}%</span>
        </div>

        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Em Custódia / Disputa
          </span>
          <strong className="text-2xl font-extrabold text-on-surface block">
            R$ {summary.totalEmCustodiaEscrow.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          <span className="text-[11px] text-outline block">Aguardando conferência FOB</span>
        </div>

        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1">
          <span className="text-xs font-bold uppercase text-on-surface-variant block">
            Documentos Fiscais (NF-e)
          </span>
          <strong className="text-2xl font-extrabold text-primary block">{fiscalDocs.length}</strong>
          <span className="text-[11px] text-outline block">Vinculados em /pedidos</span>
        </div>
      </div>

      <div className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container pb-3">
          <h2 className="font-extrabold text-base text-on-surface">Demonstrativo de Pedidos</h2>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 font-semibold"
          >
            <option value="todos">Todos os status</option>
            <option value="aguardando_pagamento">Aguardando pagamento</option>
            <option value="em_custodia_escrow">Em custódia Escrow</option>
            <option value="repasse_liquidado_d0">Repasse liquidado D+0</option>
            <option value="em_disputa">Em disputa</option>
            <option value="estornado">Estornado</option>
          </select>
        </div>

        {loading ? (
          <p className="py-6 text-center text-on-surface-variant">Gerando demonstrativo...</p>
        ) : filteredOrders.length === 0 ? (
          <p className="py-6 text-center text-on-surface-variant">
            Nenhum pedido encontrado para os filtros atuais.
          </p>
        ) : (
          <>
            <div className="md:hidden space-y-3">
              {filteredOrders.map((o) => (
                <div
                  key={o.id}
                  className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/25 space-y-1.5"
                >
                  <div className="flex justify-between items-center">
                    <span className="font-mono font-bold text-primary">{o.codigoPedido}</span>
                    <span className="px-2 py-0.5 rounded bg-surface-container text-[10px] font-bold uppercase">
                      {o.statusPagamento}
                    </span>
                  </div>
                  <p className="font-bold text-on-surface">{o.tituloLote}</p>
                  <p className="text-on-surface-variant">
                    Bruto: R$ {o.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} • Líquido: R${' '}
                    {o.valorRepasseLiquidoFornecedor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-surface-container-low text-[10px] uppercase font-bold text-on-surface-variant">
                  <tr>
                    <th className="p-3">Pedido</th>
                    <th className="p-3">Lote</th>
                    <th className="p-3">Valor Bruto</th>
                    <th className="p-3">Comissão</th>
                    <th className="p-3">Repasse Líquido</th>
                    <th className="p-3">Pagamento</th>
                    <th className="p-3">Logística</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {filteredOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="p-3 font-mono font-bold text-primary">{o.codigoPedido}</td>
                      <td className="p-3 font-semibold text-on-surface">{o.tituloLote}</td>
                      <td className="p-3 font-bold">
                        R$ {o.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3">{o.percentualComissao}%</td>
                      <td className="p-3 font-bold text-secondary">
                        R$ {o.valorRepasseLiquidoFornecedor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 uppercase font-bold text-[10px]">{o.statusPagamento}</td>
                      <td className="p-3 uppercase text-[10px] text-on-surface-variant">{o.statusLogistica}</td>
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

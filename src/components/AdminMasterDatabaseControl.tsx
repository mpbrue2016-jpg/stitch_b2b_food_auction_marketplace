'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCnpj, formatCpf, formatPhoneBr } from '@/lib/format';
import { isSoleAdminEmail } from '@/lib/auth-admin';
import {
  DEMO_CATEGORIES,
  DEMO_ORDERS,
  DEMO_PROFILES,
  DEMO_PROPOSALS,
  getDemoBidsByLot,
  getDemoLots,
} from '@/lib/demo-data';
import type { UserProfile } from '@/lib/types';

interface AdminAuctionRecord {
  id: string;
  codigoLote: string;
  produtoId: string;
  titulo: string;
  marca: string;
  gtinEan: string;
  totalCaixas: number;
  paletes: number;
  fornecedorId: string;
  categoriaNome: string;
  tipoVenda: string;
  status: string;
  precoInicial: number;
  lanceAtual: number;
  precoUnitarioAtual: number;
  dataValidade: string;
  isDemo: boolean;
  createdAt: string;
}

interface AdminOrderRecord {
  id: string;
  codigoPedido: string;
  auctionId: string | null;
  compradorId: string;
  fornecedorId: string;
  valorTotalArremate: number;
  valorComissaoPlataforma: number;
  valorRepasseLiquido: number;
  statusPagamento: string;
  statusLogistica: string;
  tipoFrete: string;
  emDisputa: boolean;
  isDemo: boolean;
  createdAt: string;
}

interface AdminProposalRecord {
  id: string;
  auctionId: string;
  compradorId: string;
  fornecedorId: string;
  quantidadeCaixas: number;
  precoUnitarioOfertado: number;
  valorTotalProposta: number;
  contrapropostaPrecoUnitario: number | null;
  status: string;
  isDemo: boolean;
  createdAt: string;
}

interface AdminBidRecord {
  id: string;
  auctionId: string;
  compradorId: string;
  valorLance: number;
  status: string;
  isDemo: boolean;
  createdAt: string;
}

interface AdminCategoryRecord {
  id: string;
  nome: string;
  slug: string;
  ativo: boolean;
}

type MasterTab = 'usuarios' | 'lotes' | 'pedidos' | 'propostas_lances' | 'categorias';

export function AdminMasterDatabaseControl({
  demoMode = false,
  onExternalSync,
}: {
  demoMode?: boolean;
  onExternalSync?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<MasterTab>('usuarios');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [adminKeyConfigured, setAdminKeyConfigured] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [userFilter, setUserFilter] = useState<
    'todos' | 'comprador' | 'fornecedor' | 'anunciante' | 'empresa' | 'pessoa_fisica' | 'suspenso'
  >('todos');
  const [envFilter, setEnvFilter] = useState<'todos' | 'real' | 'demo'>('todos');

  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [auctions, setAuctions] = useState<AdminAuctionRecord[]>([]);
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [proposals, setProposals] = useState<AdminProposalRecord[]>([]);
  const [bids, setBids] = useState<AdminBidRecord[]>([]);
  const [categories, setCategories] = useState<AdminCategoryRecord[]>([]);

  // Modal de edição completa de usuário
  const [editingUser, setEditingUser] = useState<{
    id: string;
    email: string;
    razaoSocial: string;
    nomeFantasia: string;
    role: 'comprador' | 'fornecedor';
    tipoPessoa: 'PF' | 'PJ';
    perfilComercial: string;
    cpf: string;
    cnpj: string;
    telefone: string;
    cidade: string;
    uf: string;
    limiteCreditoEscrow: number;
    statusAprovacao: string;
  } | null>(null);

  // Modal de edição completa de lote/leilão
  const [editingAuction, setEditingAuction] = useState<{
    id: string;
    codigoLote: string;
    titulo: string;
    status: string;
    tipoVenda: string;
    lanceAtual: number;
    precoUnitarioAtual: number;
    totalCaixas: number;
    paletes: number;
  } | null>(null);

  // Modal de edição completa de pedido
  const [editingOrder, setEditingOrder] = useState<{
    id: string;
    codigoPedido: string;
    statusPagamento: string;
    statusLogistica: string;
    valorTotalArremate: number;
    emDisputa: boolean;
  } | null>(null);

  const loadAll = useCallback(async () => {
    if (demoMode) {
      setAdminKeyConfigured(false);
      setProfiles(DEMO_PROFILES.map((p) => ({ ...p })));
      const demoLots = getDemoLots();
      setAuctions(
        demoLots.map((l) => ({
          id: l.id,
          codigoLote: l.codigoLote,
          produtoId: l.produto.id,
          titulo: l.produto.titulo,
          marca: l.produto.marca,
          gtinEan: l.produto.gtinEan,
          totalCaixas: l.produto.totalCaixas,
          paletes: l.produto.paletes,
          fornecedorId: l.produto.fornecedorId || '',
          categoriaNome: l.produto.categoriaId,
          tipoVenda: l.tipoVenda,
          status: l.status,
          precoInicial: l.lanceInicial,
          lanceAtual: l.lanceAtual,
          precoUnitarioAtual: l.precoUnitarioAtual,
          dataValidade: l.produto.dataValidade,
          isDemo: true,
          createdAt: l.terminaEm,
        }))
      );
      setOrders(
        DEMO_ORDERS.map((o) => ({
          id: o.id,
          codigoPedido: o.codigoPedido,
          auctionId: o.loteId,
          compradorId: o.compradorId,
          fornecedorId: o.fornecedorId,
          valorTotalArremate: o.valorTotalArremate,
          valorComissaoPlataforma: o.valorComissaoPlataforma,
          valorRepasseLiquido: o.valorRepasseLiquidoFornecedor,
          statusPagamento: o.statusPagamento,
          statusLogistica: o.statusLogistica,
          tipoFrete: 'FOB',
          emDisputa: o.statusPagamento === 'em_disputa',
          isDemo: true,
          createdAt: o.criadoEm,
        }))
      );
      setProposals(
        DEMO_PROPOSALS.map((pr) => ({
          id: pr.id,
          auctionId: pr.loteId,
          compradorId: pr.compradorId,
          fornecedorId: pr.fornecedorId,
          quantidadeCaixas: pr.quantidadeCaixas,
          precoUnitarioOfertado: pr.precoUnitarioOfertado,
          valorTotalProposta: pr.valorTotalProposta,
          contrapropostaPrecoUnitario: pr.contrapropostaPrecoUnitario ?? null,
          status: pr.status,
          isDemo: true,
          createdAt: pr.criadaEm,
        }))
      );
      setBids(
        demoLots.slice(0, 3).flatMap((l) =>
          getDemoBidsByLot(l.id).map((b) => ({
            id: b.id,
            auctionId: b.loteId,
            compradorId: b.compradorId,
            valorLance: b.valorLance,
            status: 'ativo',
            isDemo: true,
            createdAt: b.criadoEm,
          }))
        )
      );
      setCategories(
        DEMO_CATEGORIES.map((c) => ({
          id: c.id,
          nome: c.nome,
          slug: c.slug,
          ativo: true,
        }))
      );
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/admin/controle', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setAdminKeyConfigured(Boolean(data.adminKeyConfigured));
        setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
        setAuctions(Array.isArray(data.auctions) ? data.auctions : []);
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setProposals(Array.isArray(data.proposals) ? data.proposals : []);
        setBids(Array.isArray(data.bids) ? data.bids : []);
        setCategories(Array.isArray(data.categories) ? data.categories : []);
        if (Array.isArray(data.warnings) && data.warnings.length > 0) {
          setFeedback({
            type: 'err',
            text: `Algumas consultas do banco retornaram aviso: ${data.warnings.join(' | ')}`,
          });
        }
      } else {
        setFeedback({
          type: 'err',
          text: data?.error || `Falha ao carregar controle do banco (HTTP ${res.status}).`,
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Erro de comunicação ao carregar dados do banco.' });
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runMutation = async (
    method: 'PATCH' | 'DELETE',
    entity: string,
    id: string,
    action?: string,
    payload?: Record<string, unknown>,
    successMsg?: string
  ) => {
    if (demoMode) {
      if (entity === 'profile') {
        if (method === 'DELETE') {
          setProfiles((prev) => prev.filter((p) => p.id !== id));
        } else {
          setProfiles((prev) =>
            prev.map((p) => {
              if (p.id !== id) return p;
              if (action === 'suspender') return { ...p, statusAprovacao: 'suspenso' };
              if (action === 'reativar') return { ...p, statusAprovacao: 'aprovado' };
              return {
                ...p,
                razaoSocial: String(payload?.razaoSocial ?? p.razaoSocial),
                nomeFantasia: String(payload?.nomeFantasia ?? p.nomeFantasia),
                role: (payload?.role as UserProfile['role']) ?? p.role,
                cpf: typeof payload?.cpf === 'string' ? payload.cpf : p.cpf,
                cnpj: typeof payload?.cnpj === 'string' ? payload.cnpj : p.cnpj,
                telefone: typeof payload?.telefone === 'string' ? payload.telefone : p.telefone,
                limiteCreditoEscrow:
                  payload?.limiteCreditoEscrow !== undefined
                    ? Number(payload.limiteCreditoEscrow)
                    : p.limiteCreditoEscrow,
                statusAprovacao:
                  (payload?.statusAprovacao as UserProfile['statusAprovacao']) ??
                  p.statusAprovacao,
              };
            })
          );
        }
      } else if (entity === 'auction') {
        if (method === 'DELETE') {
          setAuctions((prev) => prev.filter((a) => a.id !== id));
        } else {
          setAuctions((prev) =>
            prev.map((a) => {
              if (a.id !== id) return a;
              if (action === 'suspender') return { ...a, status: 'cancelado' };
              if (action === 'reativar') return { ...a, status: 'ativo' };
              return {
                ...a,
                titulo: String(payload?.titulo ?? a.titulo),
                status: String(payload?.status ?? a.status),
                tipoVenda: String(payload?.tipoVenda ?? a.tipoVenda),
                lanceAtual:
                  payload?.lanceAtual !== undefined ? Number(payload.lanceAtual) : a.lanceAtual,
                totalCaixas:
                  payload?.totalCaixas !== undefined ? Number(payload.totalCaixas) : a.totalCaixas,
              };
            })
          );
        }
      } else if (entity === 'order') {
        if (method === 'DELETE') {
          setOrders((prev) => prev.filter((o) => o.id !== id));
        } else {
          setOrders((prev) =>
            prev.map((o) => {
              if (o.id !== id) return o;
              if (action === 'suspender') {
                return {
                  ...o,
                  statusPagamento: 'estornado',
                  statusLogistica: 'divergencia',
                  emDisputa: true,
                };
              }
              return {
                ...o,
                statusPagamento: String(payload?.statusPagamento ?? o.statusPagamento),
                statusLogistica: String(payload?.statusLogistica ?? o.statusLogistica),
                valorTotalArremate:
                  payload?.valorTotalArremate !== undefined
                    ? Number(payload.valorTotalArremate)
                    : o.valorTotalArremate,
              };
            })
          );
        }
      } else if (entity === 'proposal') {
        if (method === 'DELETE') {
          setProposals((prev) => prev.filter((pr) => pr.id !== id));
        } else {
          setProposals((prev) =>
            prev.map((pr) =>
              pr.id === id ? { ...pr, status: String(payload?.status ?? 'recusada') } : pr
            )
          );
        }
      } else if (entity === 'bid' && method === 'DELETE') {
        setBids((prev) => prev.filter((b) => b.id !== id));
      } else if (entity === 'category') {
        if (method === 'DELETE') {
          setCategories((prev) => prev.filter((c) => c.id !== id));
        } else {
          setCategories((prev) =>
            prev.map((c) =>
              c.id === id ? { ...c, ativo: Boolean(payload?.ativo ?? !c.ativo) } : c
            )
          );
        }
      }
      setConfirmDeleteKey(null);
      setFeedback({
        type: 'ok',
        text: `[Modo Modelo] ${successMsg || 'Simulação aplicada na página demonstrativa (banco real preservado).'}`,
      });
      return true;
    }

    setBusyId(`${entity}:${id}`);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/controle', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity, id, action, payload }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          type: 'err',
          text: data?.error || 'Não foi possível concluir a operação no banco.',
        });
        return false;
      }
      setConfirmDeleteKey(null);
      setFeedback({
        type: 'ok',
        text: data?.message || successMsg || 'Registro atualizado no banco com auditoria WORM.',
      });
      await loadAll();
      onExternalSync?.();
      return true;
    } catch {
      setFeedback({ type: 'err', text: 'Falha de conexão com o servidor.' });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const q = searchTerm.trim().toLowerCase();

  const filteredProfiles = useMemo(() => {
    return profiles.filter((p) => {
      if (envFilter === 'real' && p.isDemo) return false;
      if (envFilter === 'demo' && !p.isDemo) return false;
      const perfil = (p.perfilComercial || p.role || '').toLowerCase();
      if (userFilter === 'comprador' && p.role !== 'comprador' && perfil !== 'comprador') return false;
      if (userFilter === 'fornecedor' && p.role !== 'fornecedor' && perfil !== 'fornecedor') return false;
      if (userFilter === 'anunciante' && perfil !== 'anunciante') return false;
      if (userFilter === 'empresa' && perfil !== 'empresa') return false;
      if (userFilter === 'pessoa_fisica' && perfil !== 'pessoa_fisica' && p.tipoPessoa !== 'PF') {
        return false;
      }
      if (userFilter === 'suspenso' && p.statusAprovacao !== 'suspenso') return false;
      if (!q) return true;
      return (
        p.email.toLowerCase().includes(q) ||
        p.razaoSocial.toLowerCase().includes(q) ||
        p.nomeFantasia.toLowerCase().includes(q) ||
        (p.cpf || '').toLowerCase().includes(q) ||
        (p.cnpj || '').toLowerCase().includes(q)
      );
    });
  }, [profiles, envFilter, userFilter, q]);

  const classificationCounts = useMemo(() => {
    const base = profiles.filter((p) => {
      if (envFilter === 'real' && p.isDemo) return false;
      if (envFilter === 'demo' && !p.isDemo) return false;
      return true;
    });
    return {
      todos: base.length,
      comprador: base.filter((p) => (p.perfilComercial || p.role) === 'comprador').length,
      fornecedor: base.filter((p) => (p.perfilComercial || p.role) === 'fornecedor').length,
      anunciante: base.filter((p) => p.perfilComercial === 'anunciante').length,
      empresa: base.filter((p) => p.perfilComercial === 'empresa').length,
      pessoa_fisica: base.filter((p) => p.perfilComercial === 'pessoa_fisica' || p.tipoPessoa === 'PF').length,
      suspenso: base.filter((p) => p.statusAprovacao === 'suspenso').length,
    };
  }, [profiles, envFilter]);

  const filteredAuctions = useMemo(() => {
    return auctions.filter((a) => {
      if (envFilter === 'real' && a.isDemo) return false;
      if (envFilter === 'demo' && !a.isDemo) return false;
      if (!q) return true;
      return (
        a.codigoLote.toLowerCase().includes(q) ||
        a.titulo.toLowerCase().includes(q) ||
        a.marca.toLowerCase().includes(q) ||
        a.gtinEan.toLowerCase().includes(q)
      );
    });
  }, [auctions, envFilter, q]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (envFilter === 'real' && o.isDemo) return false;
      if (envFilter === 'demo' && !o.isDemo) return false;
      if (!q) return true;
      return (
        o.codigoPedido.toLowerCase().includes(q) ||
        o.statusPagamento.toLowerCase().includes(q) ||
        o.statusLogistica.toLowerCase().includes(q)
      );
    });
  }, [orders, envFilter, q]);

  const filteredProposals = useMemo(() => {
    return proposals.filter((p) => {
      if (envFilter === 'real' && p.isDemo) return false;
      if (envFilter === 'demo' && !p.isDemo) return false;
      if (!q) return true;
      return p.id.toLowerCase().includes(q) || p.status.toLowerCase().includes(q);
    });
  }, [proposals, envFilter, q]);

  const filteredBids = useMemo(() => {
    return bids.filter((b) => {
      if (envFilter === 'real' && b.isDemo) return false;
      if (envFilter === 'demo' && !b.isDemo) return false;
      if (!q) return true;
      return b.id.toLowerCase().includes(q) || b.auctionId.toLowerCase().includes(q);
    });
  }, [bids, envFilter, q]);

  const renderDeleteButton = (entity: string, id: string, label: string) => {
    const key = `${entity}:${id}`;
    const isBusy = busyId === key;
    if (confirmDeleteKey === key) {
      return (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void runMutation('DELETE', entity, id, 'excluir', undefined, `${label} excluído do banco.`)}
            className="px-2 py-1 rounded bg-error text-white text-[10px] font-extrabold hover:opacity-90 disabled:opacity-50"
          >
            {isBusy ? 'Excluindo...' : 'Confirmar'}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDeleteKey(null)}
            className="px-2 py-1 rounded bg-surface-container text-on-surface text-[10px] font-bold"
          >
            Não
          </button>
        </div>
      );
    }
    return (
      <button
        type="button"
        disabled={isBusy}
        onClick={() => setConfirmDeleteKey(key)}
        className="px-2.5 py-1 rounded bg-error-container text-on-error-container hover:bg-error hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50"
      >
        Excluir
      </button>
    );
  };

  return (
    <section
      id="controle-banco"
      className="bg-surface-container-lowest p-6 rounded-2xl border-2 border-tertiary/30 shadow-sm space-y-5 text-xs"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-surface-container pb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="material-symbols-outlined text-tertiary text-[22px]">
              admin_panel_settings
            </span>
            <h3 className="font-extrabold text-base text-on-surface uppercase">
              Controle Total do Banco de Dados &amp; Usuários (Compra e Venda)
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed text-[10px] font-extrabold uppercase">
              Admin Master
            </span>
          </div>
          <p className="text-[11px] text-on-surface-variant mt-1">
            Altere, suspenda, reative ou exclua usuários (compradores, fornecedores, PF/PJ), lotes de venda, pedidos, negociações, lances e categorias com registro WORM.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-on-surface font-bold text-xs hover:bg-surface-container transition-colors shrink-0"
        >
          {loading ? 'Sincronizando...' : 'Atualizar Banco'}
        </button>
      </div>

      {!adminKeyConfigured && !demoMode && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-semibold">
          Aviso operacional: `SUPABASE_SERVICE_ROLE_KEY` não está configurada no servidor. Alterações e suspensões no banco `public.*` funcionam normalmente pela sessão Admin Master, mas a exclusão definitiva na tabela interna `auth.users` requer `SUPABASE_SERVICE_ROLE_KEY` configurada na Vercel.
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl font-bold flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-secondary-container/30 border border-secondary/40 text-secondary'
              : 'bg-error-container text-on-error-container border border-error/40'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline text-[11px]"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Abas de Controle */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'usuarios', label: `Usuários (${profiles.length})` },
            { id: 'lotes', label: `Lotes & Vendas (${auctions.length})` },
            { id: 'pedidos', label: `Pedidos & Compras (${orders.length})` },
            { id: 'propostas_lances', label: `Propostas (${proposals.length}) & Lances (${bids.length})` },
            { id: 'categorias', label: `Categorias (${categories.length})` },
          ] as Array<{ id: MasterTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setConfirmDeleteKey(null);
            }}
            className={`px-3.5 py-2 rounded-xl font-bold text-xs transition-all ${
              activeTab === tab.id
                ? 'bg-tertiary text-white shadow-sm'
                : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant/30'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filtros Globais */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-surface-container-low p-3 rounded-xl border border-outline-variant/30">
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Buscar por nome, e-mail, CPF, CNPJ, código de lote ou pedido..."
          className="flex-1 bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs focus:outline-none focus:ring-2 focus:ring-tertiary"
        />
        <div className="flex flex-wrap gap-2">
          {activeTab === 'usuarios' && (
            <select
              value={userFilter}
              onChange={(e) =>
                setUserFilter(
                  e.target.value as
                    | 'todos'
                    | 'comprador'
                    | 'fornecedor'
                    | 'anunciante'
                    | 'empresa'
                    | 'pessoa_fisica'
                    | 'suspenso'
                )
              }
              className="bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs font-bold"
            >
              <option value="todos">Todas as Classificações ({classificationCounts.todos})</option>
              <option value="comprador">Compradores / Pequeno Comércio ({classificationCounts.comprador})</option>
              <option value="fornecedor">Fornecedores / Indústria ({classificationCounts.fornecedor})</option>
              <option value="anunciante">Anunciantes Pagos ({classificationCounts.anunciante})</option>
              <option value="empresa">Empresas Independentes ({classificationCounts.empresa})</option>
              <option value="pessoa_fisica">Pessoas Físicas CPF ({classificationCounts.pessoa_fisica})</option>
              <option value="suspenso">Somente Suspensos ({classificationCounts.suspenso})</option>
            </select>
          )}
          <select
            value={envFilter}
            onChange={(e) => setEnvFilter(e.target.value as 'todos' | 'real' | 'demo')}
            className="bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs font-bold"
          >
            <option value="todos">Banco Completo (Real + Modelo)</option>
            <option value="real">Somente Dados Reais (Original)</option>
            <option value="demo">Somente Dados Modelo (Demo)</option>
          </select>
        </div>
      </div>

      {/* Junção Rápida por Classificação de Usuários com Contadores */}
      {activeTab === 'usuarios' && (
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'todos', label: 'Todos', count: classificationCounts.todos },
              { key: 'comprador', label: 'Comprador / Mercearia / MEI', count: classificationCounts.comprador },
              { key: 'fornecedor', label: 'Fornecedor / Indústria', count: classificationCounts.fornecedor },
              { key: 'anunciante', label: 'Anunciante Pago', count: classificationCounts.anunciante },
              { key: 'empresa', label: 'Empresa (CNPJ)', count: classificationCounts.empresa },
              { key: 'pessoa_fisica', label: 'Pessoa Física (CPF)', count: classificationCounts.pessoa_fisica },
              { key: 'suspenso', label: 'Suspensos', count: classificationCounts.suspenso },
            ] as const
          ).map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setUserFilter(chip.key)}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold border transition-colors ${
                userFilter === chip.key
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-primary/40'
              }`}
            >
              {chip.label} ({chip.count})
            </button>
          ))}
        </div>
      )}

      {/* ABA 1: USUÁRIOS */}
      {activeTab === 'usuarios' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[820px]">
            <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
              <tr>
                <th className="p-3">Titular / E-mail</th>
                <th className="p-3">Documento (CPF/CNPJ)</th>
                <th className="p-3">Compra / Venda</th>
                <th className="p-3">Origem</th>
                <th className="p-3">Status</th>
                <th className="p-3">Ações Master</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {filteredProfiles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-on-surface-variant">
                    Nenhum usuário encontrado para o filtro atual.
                  </td>
                </tr>
              ) : (
                filteredProfiles.map((u) => {
                  const isMaster = isSoleAdminEmail(u.email) || u.role === 'admin';
                  const isSuspended = u.statusAprovacao === 'suspenso';
                  return (
                    <tr key={u.id} className="hover:bg-surface-container-low/40">
                      <td className="p-3">
                        <span className="font-bold text-on-surface block">
                          {u.nomeFantasia || u.razaoSocial}
                        </span>
                        <span className="text-[11px] text-on-surface-variant block">
                          {u.email} • {u.endereco?.cidade || 'SP'}/{u.endereco?.uf || 'SP'}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px]">
                        <div>{u.cnpj || u.cpf || '—'}</div>
                        {u.cnpj && u.cpf && (
                          <div className="text-[10px] text-on-surface-variant">CPF: {u.cpf}</div>
                        )}
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                            u.role === 'admin'
                              ? 'bg-tertiary text-white'
                              : u.role === 'fornecedor'
                              ? 'bg-secondary-fixed text-on-secondary-fixed'
                              : 'bg-primary-fixed text-on-primary-fixed'
                          }`}
                        >
                          {u.role === 'fornecedor'
                            ? 'Venda (Fornecedor)'
                            : u.role === 'admin'
                            ? 'Admin Master'
                            : 'Compra (Comprador)'}
                        </span>
                        <span className="block text-[10px] text-on-surface-variant font-semibold mt-1 uppercase">
                          Classif.: {u.perfilComercial || u.role} ({u.tipoPessoa || (u.cpf && !u.cnpj ? 'PF' : 'PJ')})
                        </span>
                      </td>
                      <td className="p-3">
                        <span className="text-[10px] font-bold uppercase text-on-surface-variant">
                          {u.isDemo ? 'Modelo' : 'Real'}
                        </span>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                            u.statusAprovacao === 'aprovado'
                              ? 'bg-secondary-fixed text-on-secondary-fixed'
                              : isSuspended || u.statusAprovacao === 'rejeitado'
                              ? 'bg-error text-white'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {u.statusAprovacao}
                        </span>
                      </td>
                      <td className="p-3">
                        {isMaster ? (
                          <span className="text-[10px] font-bold text-tertiary">
                            Titular Protegido
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingUser({
                                  id: u.id,
                                  email: u.email,
                                  razaoSocial: u.razaoSocial,
                                  nomeFantasia: u.nomeFantasia,
                                  role: u.role === 'fornecedor' ? 'fornecedor' : 'comprador',
                                  tipoPessoa: u.tipoPessoa === 'PF' ? 'PF' : 'PJ',
                                  perfilComercial: u.perfilComercial || u.role,
                                  cpf: u.cpf || '',
                                  cnpj: u.cnpj || '',
                                  telefone: u.telefone || '',
                                  cidade: u.endereco?.cidade || 'São Paulo',
                                  uf: u.endereco?.uf || 'SP',
                                  limiteCreditoEscrow: u.limiteCreditoEscrow || 0,
                                  statusAprovacao: u.statusAprovacao || 'aprovado',
                                })
                              }
                              className="px-2.5 py-1 rounded bg-primary text-white text-[11px] font-bold hover:opacity-90"
                            >
                              Alterar
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `profile:${u.id}`}
                              onClick={() =>
                                void runMutation(
                                  'PATCH',
                                  'profile',
                                  u.id,
                                  isSuspended ? 'reativar' : 'suspender',
                                  undefined,
                                  isSuspended
                                    ? `Usuário ${u.email} reativado.`
                                    : `Usuário ${u.email} suspenso.`
                                )
                              }
                              className={`px-2.5 py-1 rounded text-[11px] font-bold disabled:opacity-50 ${
                                isSuspended
                                  ? 'bg-secondary text-white'
                                  : 'bg-amber-500 text-white'
                              }`}
                            >
                              {isSuspended ? 'Reativar' : 'Suspender'}
                            </button>
                            {renderDeleteButton('profile', u.id, `Usuário ${u.email}`)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ABA 2: LOTES & VENDAS */}
      {activeTab === 'lotes' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[820px]">
            <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
              <tr>
                <th className="p-3">Lote / Título</th>
                <th className="p-3">Modalidade</th>
                <th className="p-3">Valor Atual / Unit.</th>
                <th className="p-3">Status</th>
                <th className="p-3">Ações Master</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {filteredAuctions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-on-surface-variant">
                    Nenhum lote encontrado para o filtro atual.
                  </td>
                </tr>
              ) : (
                filteredAuctions.map((lot) => {
                  const isCanceled = lot.status === 'cancelado';
                  return (
                    <tr key={lot.id} className="hover:bg-surface-container-low/40">
                      <td className="p-3">
                        <span className="font-bold text-on-surface block">{lot.titulo}</span>
                        <span className="text-[11px] text-on-surface-variant font-mono">
                          #{lot.codigoLote} • {lot.totalCaixas} cx • {lot.isDemo ? 'Modelo' : 'Real'}
                        </span>
                      </td>
                      <td className="p-3 uppercase font-bold text-[11px]">{lot.tipoVenda}</td>
                      <td className="p-3 font-mono">
                        <div className="font-bold text-primary">
                          R$ {lot.lanceAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[10px] text-on-surface-variant">
                          R$ {lot.precoUnitarioAtual.toFixed(2)}/un
                        </div>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                            lot.status === 'ativo' || lot.status === 'reta_final'
                              ? 'bg-secondary-fixed text-on-secondary-fixed'
                              : isCanceled
                              ? 'bg-error text-white'
                              : 'bg-surface-container text-on-surface'
                          }`}
                        >
                          {lot.status}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingAuction({
                                id: lot.id,
                                codigoLote: lot.codigoLote,
                                titulo: lot.titulo,
                                status: lot.status,
                                tipoVenda: lot.tipoVenda,
                                lanceAtual: lot.lanceAtual,
                                precoUnitarioAtual: lot.precoUnitarioAtual,
                                totalCaixas: lot.totalCaixas,
                                paletes: lot.paletes,
                              })
                            }
                            className="px-2.5 py-1 rounded bg-primary text-white text-[11px] font-bold"
                          >
                            Alterar
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `auction:${lot.id}`}
                            onClick={() =>
                              void runMutation(
                                'PATCH',
                                'auction',
                                lot.id,
                                isCanceled ? 'reativar' : 'suspender',
                                undefined,
                                isCanceled
                                  ? `Lote ${lot.codigoLote} reativado.`
                                  : `Lote ${lot.codigoLote} suspenso.`
                              )
                            }
                            className={`px-2.5 py-1 rounded text-[11px] font-bold text-white ${
                              isCanceled ? 'bg-secondary' : 'bg-amber-500'
                            }`}
                          >
                            {isCanceled ? 'Reativar' : 'Suspender'}
                          </button>
                          {renderDeleteButton('auction', lot.id, `Lote ${lot.codigoLote}`)}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ABA 3: PEDIDOS & COMPRAS */}
      {activeTab === 'pedidos' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[820px]">
            <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
              <tr>
                <th className="p-3">Código Pedido</th>
                <th className="p-3">Valor Total / Repasse</th>
                <th className="p-3">Financeiro</th>
                <th className="p-3">Logística</th>
                <th className="p-3">Ações Master</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-on-surface-variant">
                    Nenhum pedido encontrado.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-surface-container-low/40">
                    <td className="p-3 font-mono">
                      <span className="font-bold text-on-surface block">{ord.codigoPedido}</span>
                      <span className="text-[10px] text-on-surface-variant">
                        {ord.tipoFrete} • {ord.isDemo ? 'Modelo' : 'Real'}
                      </span>
                    </td>
                    <td className="p-3 font-mono">
                      <div className="font-bold text-primary">
                        R$ {ord.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-secondary">
                        Líquido: R$ {ord.valorRepasseLiquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded bg-surface-container font-bold text-[10px] uppercase">
                        {ord.statusPagamento}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded bg-surface-container font-bold text-[10px] uppercase">
                        {ord.statusLogistica}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingOrder({
                              id: ord.id,
                              codigoPedido: ord.codigoPedido,
                              statusPagamento: ord.statusPagamento,
                              statusLogistica: ord.statusLogistica,
                              valorTotalArremate: ord.valorTotalArremate,
                              emDisputa: ord.emDisputa,
                            })
                          }
                          className="px-2.5 py-1 rounded bg-primary text-white text-[11px] font-bold"
                        >
                          Alterar
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `order:${ord.id}`}
                          onClick={() =>
                            void runMutation(
                              'PATCH',
                              'order',
                              ord.id,
                              'suspender',
                              undefined,
                              `Pedido ${ord.codigoPedido} suspenso/estornado.`
                            )
                          }
                          className="px-2.5 py-1 rounded bg-amber-500 text-white text-[11px] font-bold"
                        >
                          Suspender
                        </button>
                        {renderDeleteButton('order', ord.id, `Pedido ${ord.codigoPedido}`)}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ABA 4: PROPOSTAS & LANCES */}
      {activeTab === 'propostas_lances' && (
        <div className="space-y-6">
          <div>
            <h4 className="font-bold text-xs uppercase text-on-surface mb-2">
              Negociações Diretas ({filteredProposals.length})
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[700px]">
                <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
                  <tr>
                    <th className="p-2.5">ID</th>
                    <th className="p-2.5">Caixas / Valor</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {filteredProposals.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-on-surface-variant">
                        Nenhuma proposta registrada.
                      </td>
                    </tr>
                  ) : (
                    filteredProposals.map((pr) => (
                      <tr key={pr.id}>
                        <td className="p-2.5 font-mono text-[11px]">
                          {pr.id.slice(0, 8)} • {pr.isDemo ? 'Modelo' : 'Real'}
                        </td>
                        <td className="p-2.5 font-mono">
                          {pr.quantidadeCaixas} cx • R${' '}
                          {pr.valorTotalProposta.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="p-2.5 uppercase font-bold text-[10px]">{pr.status}</td>
                        <td className="p-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void runMutation(
                                  'PATCH',
                                  'proposal',
                                  pr.id,
                                  'editar',
                                  { status: pr.status === 'recusada' ? 'pendente' : 'recusada' },
                                  'Status da proposta atualizado.'
                                )
                              }
                              className="px-2.5 py-1 rounded bg-amber-500 text-white text-[11px] font-bold"
                            >
                              {pr.status === 'recusada' ? 'Reabrir' : 'Suspender'}
                            </button>
                            {renderDeleteButton('proposal', pr.id, 'Proposta')}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h4 className="font-bold text-xs uppercase text-on-surface mb-2">
              Lances Registrados ({filteredBids.length})
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[700px]">
                <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
                  <tr>
                    <th className="p-2.5">Lance ID</th>
                    <th className="p-2.5">Valor do Lance</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Excluir Lance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container">
                  {filteredBids.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-on-surface-variant">
                        Nenhum lance registrado.
                      </td>
                    </tr>
                  ) : (
                    filteredBids.map((b) => (
                      <tr key={b.id}>
                        <td className="p-2.5 font-mono text-[11px]">
                          {b.id.slice(0, 8)} • {b.isDemo ? 'Modelo' : 'Real'}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-primary">
                          R$ {b.valorLance.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="p-2.5 uppercase font-bold text-[10px]">{b.status}</td>
                        <td className="p-2.5">{renderDeleteButton('bid', b.id, 'Lance')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ABA 5: CATEGORIAS */}
      {activeTab === 'categorias' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
              <tr>
                <th className="p-3">Categoria</th>
                <th className="p-3">Slug</th>
                <th className="p-3">Ativo</th>
                <th className="p-3">Ações Master</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {categories.map((cat) => (
                <tr key={cat.id}>
                  <td className="p-3 font-bold text-on-surface">{cat.nome}</td>
                  <td className="p-3 font-mono text-[11px]">{cat.slug}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        cat.ativo
                          ? 'bg-secondary-fixed text-on-secondary-fixed'
                          : 'bg-error-container text-on-error-container'
                      }`}
                    >
                      {cat.ativo ? 'Ativa' : 'Suspensa'}
                    </span>
                  </td>
                  <td className="p-3 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void runMutation(
                          'PATCH',
                          'category',
                          cat.id,
                          'editar',
                          { ativo: !cat.ativo },
                          `Categoria ${cat.nome} ${cat.ativo ? 'suspensa' : 'reativada'}.`
                        )
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-bold text-white ${
                        cat.ativo ? 'bg-amber-500' : 'bg-secondary'
                      }`}
                    >
                      {cat.ativo ? 'Suspender' : 'Reativar'}
                    </button>
                    {renderDeleteButton('category', cat.id, `Categoria ${cat.nome}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL EDIÇÃO DE USUÁRIO */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-outline-variant/30 space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container pb-3">
              <h4 className="font-extrabold text-sm uppercase text-on-surface">
                Alterar Usuário • {editingUser.email}
              </h4>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="text-on-surface-variant hover:text-on-surface font-bold"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Razão Social / Nome:</label>
                <input
                  type="text"
                  value={editingUser.razaoSocial}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, razaoSocial: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Nome Fantasia:</label>
                <input
                  type="text"
                  value={editingUser.nomeFantasia}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, nomeFantasia: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Papel (Compra / Venda):</label>
                <select
                  value={editingUser.role}
                  onChange={(e) =>
                    setEditingUser({
                      ...editingUser,
                      role: e.target.value as 'comprador' | 'fornecedor',
                    })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                >
                  <option value="comprador">Compra (Comprador)</option>
                  <option value="fornecedor">Venda (Fornecedor)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Status da Conta:</label>
                <select
                  value={editingUser.statusAprovacao}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, statusAprovacao: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                >
                  <option value="aprovado">Aprovado (Ativo)</option>
                  <option value="em_analise">Em Análise</option>
                  <option value="pendente">Pendente</option>
                  <option value="suspenso">Suspenso</option>
                  <option value="rejeitado">Rejeitado</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">CPF:</label>
                <input
                  type="text"
                  maxLength={14}
                  value={editingUser.cpf}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, cpf: formatCpf(e.target.value) })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">CNPJ:</label>
                <input
                  type="text"
                  maxLength={18}
                  value={editingUser.cnpj}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, cnpj: formatCnpj(e.target.value) })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Telefone:</label>
                <input
                  type="text"
                  maxLength={15}
                  value={editingUser.telefone}
                  onChange={(e) =>
                    setEditingUser({
                      ...editingUser,
                      telefone: formatPhoneBr(e.target.value),
                    })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Limite Crédito Escrow (R$):</label>
                <input
                  type="number"
                  step={1000}
                  value={editingUser.limiteCreditoEscrow}
                  onChange={(e) =>
                    setEditingUser({
                      ...editingUser,
                      limiteCreditoEscrow: Number(e.target.value || 0),
                    })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl bg-surface-container text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === `profile:${editingUser.id}`}
                onClick={async () => {
                  const ok = await runMutation(
                    'PATCH',
                    'profile',
                    editingUser.id,
                    'editar',
                    {
                      razaoSocial: editingUser.razaoSocial,
                      nomeFantasia: editingUser.nomeFantasia,
                      role: editingUser.role,
                      tipoPessoa: editingUser.tipoPessoa,
                      perfilComercial: editingUser.perfilComercial,
                      cpf: editingUser.cpf,
                      cnpj: editingUser.cnpj,
                      telefone: editingUser.telefone,
                      cidade: editingUser.cidade,
                      uf: editingUser.uf,
                      limiteCreditoEscrow: editingUser.limiteCreditoEscrow,
                      statusAprovacao: editingUser.statusAprovacao,
                    },
                    `Usuário ${editingUser.email} alterado com sucesso.`
                  );
                  if (ok) setEditingUser(null);
                }}
                className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                Salvar Alterações
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIÇÃO DE LOTE/LEILÃO */}
      {editingAuction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-outline-variant/30 space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container pb-3">
              <h4 className="font-extrabold text-sm uppercase text-on-surface">
                Alterar Lote #{editingAuction.codigoLote}
              </h4>
              <button
                type="button"
                onClick={() => setEditingAuction(null)}
                className="text-on-surface-variant hover:text-on-surface font-bold"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold mb-1">Título do Lote:</label>
                <input
                  type="text"
                  value={editingAuction.titulo}
                  onChange={(e) =>
                    setEditingAuction({ ...editingAuction, titulo: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Status:</label>
                <select
                  value={editingAuction.status}
                  onChange={(e) =>
                    setEditingAuction({ ...editingAuction, status: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                >
                  <option value="ativo">ativo</option>
                  <option value="reta_final">reta_final</option>
                  <option value="encerrado">encerrado</option>
                  <option value="homologado">homologado</option>
                  <option value="cancelado">cancelado (suspenso)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Modalidade:</label>
                <select
                  value={editingAuction.tipoVenda}
                  onChange={(e) =>
                    setEditingAuction({ ...editingAuction, tipoVenda: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                >
                  <option value="leilao">leilao</option>
                  <option value="venda_direta">venda_direta</option>
                  <option value="giro_rapido">giro_rapido</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Valor Atual (R$):</label>
                <input
                  type="number"
                  step={10}
                  value={editingAuction.lanceAtual}
                  onChange={(e) =>
                    setEditingAuction({
                      ...editingAuction,
                      lanceAtual: Number(e.target.value || 0),
                    })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Caixas Totais:</label>
                <input
                  type="number"
                  value={editingAuction.totalCaixas}
                  onChange={(e) =>
                    setEditingAuction({
                      ...editingAuction,
                      totalCaixas: Number(e.target.value || 1),
                    })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingAuction(null)}
                className="px-4 py-2 rounded-xl bg-surface-container text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === `auction:${editingAuction.id}`}
                onClick={async () => {
                  const ok = await runMutation(
                    'PATCH',
                    'auction',
                    editingAuction.id,
                    'editar',
                    {
                      titulo: editingAuction.titulo,
                      status: editingAuction.status,
                      tipoVenda: editingAuction.tipoVenda,
                      lanceAtual: editingAuction.lanceAtual,
                      totalCaixas: editingAuction.totalCaixas,
                    },
                    `Lote #${editingAuction.codigoLote} atualizado.`
                  );
                  if (ok) setEditingAuction(null);
                }}
                className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold"
              >
                Salvar Alterações
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIÇÃO DE PEDIDO */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-md w-full p-6 shadow-2xl border border-outline-variant/30 space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container pb-3">
              <h4 className="font-extrabold text-sm uppercase text-on-surface">
                Alterar Pedido {editingOrder.codigoPedido}
              </h4>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="text-on-surface-variant hover:text-on-surface font-bold"
              >
                Fechar
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Status Financeiro:</label>
                <select
                  value={editingOrder.statusPagamento}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, statusPagamento: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                >
                  <option value="aguardando_pagamento">aguardando_pagamento</option>
                  <option value="em_custodia_escrow">em_custodia_escrow</option>
                  <option value="repasse_liquidado_d0">repasse_liquidado_d0</option>
                  <option value="em_disputa">em_disputa</option>
                  <option value="estornado">estornado</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Status Logístico:</label>
                <select
                  value={editingOrder.statusLogistica}
                  onChange={(e) =>
                    setEditingOrder({ ...editingOrder, statusLogistica: e.target.value })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40"
                >
                  <option value="agendamento_doca">agendamento_doca</option>
                  <option value="em_transito_fob">em_transito_fob</option>
                  <option value="conferido_doca">conferido_doca</option>
                  <option value="entregue">entregue</option>
                  <option value="divergencia">divergencia</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Valor Total Arremate (R$):</label>
                <input
                  type="number"
                  step={10}
                  value={editingOrder.valorTotalArremate}
                  onChange={(e) =>
                    setEditingOrder({
                      ...editingOrder,
                      valorTotalArremate: Number(e.target.value || 0),
                    })
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant/40 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="px-4 py-2 rounded-xl bg-surface-container text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === `order:${editingOrder.id}`}
                onClick={async () => {
                  const ok = await runMutation(
                    'PATCH',
                    'order',
                    editingOrder.id,
                    'editar',
                    {
                      statusPagamento: editingOrder.statusPagamento,
                      statusLogistica: editingOrder.statusLogistica,
                      valorTotalArremate: editingOrder.valorTotalArremate,
                    },
                    `Pedido ${editingOrder.codigoPedido} atualizado.`
                  );
                  if (ok) setEditingOrder(null);
                }}
                className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-bold"
              >
                Salvar Alterações
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

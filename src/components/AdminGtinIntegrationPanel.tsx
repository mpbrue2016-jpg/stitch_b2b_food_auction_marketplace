'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  Database,
  Edit3,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { formatGtinOriginLabel } from '@/lib/gtin';
import { AdminGtinDailyChart } from '@/components/AdminGtinDailyChart';
import type {
  ApiLogEntry,
  BarcodeLookupLog,
  BarcodeProviderId,
  BarcodeProviderQuota,
  GtinCatalogProduct,
  GtinDailyCreditPoint,
  GtinLocalCacheStatsSummary,
} from '@/lib/types';

interface GtinAdminStats {
  totalConsultas: number;
  cacheHits: number;
  taxaCachePercent: number;
  apiHits: number;
  notFoundCount: number;
  authErrorsCount: number;
  quotaErrorsCount: number;
  totalCatalogo: number;
}

export function AdminGtinIntegrationPanel() {
  const [providers, setProviders] = useState<BarcodeProviderQuota[]>([]);
  const [logs, setLogs] = useState<BarcodeLookupLog[]>([]);
  const [apiLogs, setApiLogs] = useState<ApiLogEntry[]>([]);
  const [dailyConsumption, setDailyConsumption] = useState<GtinDailyCreditPoint[]>([]);
  const [daysWindow, setDaysWindow] = useState<number>(14);
  const [logView, setLogView] = useState<'api_logs' | 'detalhado'>('api_logs');
  const [catalog, setCatalog] = useState<GtinCatalogProduct[]>([]);
  const [stats, setStats] = useState<GtinAdminStats>({
    totalConsultas: 0,
    cacheHits: 0,
    taxaCachePercent: 0,
    apiHits: 0,
    notFoundCount: 0,
    authErrorsCount: 0,
    quotaErrorsCount: 0,
    totalCatalogo: 0,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [clearingCache, setClearingCache] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingProvider, setSavingProvider] = useState<BarcodeProviderId | null>(null);
  const [localCacheStats, setLocalCacheStats] = useState<GtinLocalCacheStatsSummary>({
    activeEntries: 0,
    hits: 0,
    misses: 0,
    hitRatePercent: 0,
    ttlHours: 24,
    backend: 'memoria_temporaria',
  });

  // Rascunhos de franquia por provedor
  const [quotaDrafts, setQuotaDrafts] = useState<
    Record<string, { limiteDiario: number; limiteMensal: number; prioridade: number; ativo: boolean }>
  >({});

  // Edição manual do catálogo GTIN salvo
  const [editingProduct, setEditingProduct] = useState<GtinCatalogProduct | null>(null);
  const [savingCatalog, setSavingCatalog] = useState(false);

  const loadGtinData = useCallback(async (query = '', days = 14) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('days', String(days));
      if (query.trim()) params.set('q', query.trim());
      const res = await fetch(`/api/admin/gtin?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        const list: BarcodeProviderQuota[] = Array.isArray(data.providers) ? data.providers : [];
        setProviders(list);
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        setApiLogs(Array.isArray(data.apiLogs) ? data.apiLogs : []);
        setDailyConsumption(Array.isArray(data.dailyConsumption) ? data.dailyConsumption : []);
        setCatalog(Array.isArray(data.catalog) ? data.catalog : []);
        if (data.localCacheStats) setLocalCacheStats(data.localCacheStats);
        if (data.stats) setStats(data.stats);

        const drafts: Record<
          string,
          { limiteDiario: number; limiteMensal: number; prioridade: number; ativo: boolean }
        > = {};
        for (const p of list) {
          drafts[p.provider] = {
            limiteDiario: p.limiteDiario,
            limiteMensal: p.limiteMensal,
            prioridade: p.prioridade,
            ativo: p.ativo,
          };
        }
        setQuotaDrafts(drafts);
      }
    } catch {
      // mantém estado em falha transitória
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGtinData('', 14);
  }, [loadGtinData]);

  const handleSaveProvider = async (
    provider: BarcodeProviderId,
    resetDaily = false
  ) => {
    const draft = quotaDrafts[provider];
    if (!draft) return;
    setSavingProvider(provider);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/gtin', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_provider',
          provider,
          prioridade: draft.prioridade,
          ativo: draft.ativo,
          limiteDiario: draft.limiteDiario,
          limiteMensal: draft.limiteMensal,
          resetDaily,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setNotice(data?.message || 'Franquia e prioridade atualizadas no Supabase.');
        await loadGtinData(searchQuery, daysWindow);
      } else {
        setNotice(data?.error || 'Não foi possível salvar configuração do provedor.');
      }
    } catch {
      setNotice('Falha de comunicação ao salvar franquia da API GTIN.');
    } finally {
      setSavingProvider(null);
    }
  };

  const handleSaveEditedProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSavingCatalog(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/gtin', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_catalog',
          gtin: editingProduct.gtin,
          nome: editingProduct.nome,
          marca: editingProduct.marca,
          descricao: editingProduct.descricao,
          categoria: editingProduct.categoria,
          imagemUrl: editingProduct.imagemUrl || '',
          peso: editingProduct.peso,
          embalagem: editingProduct.embalagem,
          ncm: editingProduct.ncm,
          cest: editingProduct.cest,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setNotice(data?.message || 'Produto GTIN atualizado manualmente no Supabase.');
        setEditingProduct(null);
        await loadGtinData(searchQuery, daysWindow);
      } else {
        setNotice(data?.error || 'Não foi possível salvar edição manual do GTIN.');
      }
    } catch {
      setNotice('Erro de comunicação ao salvar catálogo GTIN.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleClearLocalCache = async () => {
    setClearingCache(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/gtin', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear_local_cache' }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        if (data?.localCacheStats) setLocalCacheStats(data.localCacheStats);
        setNotice(data?.message || 'Cache local 24h limpo com sucesso.');
      } else {
        setNotice(data?.error || 'Não foi possível limpar o cache local 24h.');
      }
    } catch {
      setNotice('Falha de comunicação ao limpar cache local 24h.');
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-5 text-xs">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-surface-container pb-3">
        <div>
          <h3 className="font-extrabold text-base text-on-surface flex items-center gap-2">
            <Barcode className="w-5 h-5 text-primary" />
            <span>Monitor de APIs GTIN / Código de Barras &amp; Consumo de Franquias</span>
          </h3>
          <p className="text-xs text-on-surface-variant">
            Consulta sequencial backend (1º OSCBR API GTIN → 2º SI5 Global → 3º Kodebar) com cache persistente sem duplicidade e tokens isolados no servidor.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void handleClearLocalCache()}
            disabled={clearingCache || loading}
            className="px-3 py-2 rounded-xl bg-white hover:bg-surface-container border border-outline-variant/40 text-on-surface font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5 text-on-surface-variant" />
            <span>{clearingCache ? 'Limpando...' : 'Limpar Cache 24h'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadGtinData(searchQuery, daysWindow)}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high text-primary font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar Telemetria</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-secondary-container/30 border border-secondary text-secondary font-bold flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline text-[11px]">
            Fechar
          </button>
        </div>
      )}

      {/* KPIs de Consumo e Cache */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1">
          <span className="text-[10px] font-bold uppercase text-on-surface-variant block">
            Consultas Auditadas
          </span>
          <strong className="text-xl font-extrabold text-primary block">
            {stats.totalConsultas}
          </strong>
          <span className="text-[10px] text-on-surface-variant block">
            {stats.apiHits} externas • {stats.cacheHits} em cache
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1">
          <span className="text-[10px] font-bold uppercase text-on-surface-variant block">
            Economia por Cache
          </span>
          <strong className="text-xl font-extrabold text-secondary block">
            {stats.taxaCachePercent}%
          </strong>
          <span className="text-[10px] text-on-surface-variant block">
            Cache 24h ({localCacheStats.backend === 'redis_e_memoria' ? 'Redis + Memória' : 'Memória'}):{' '}
            {localCacheStats.activeEntries} GTIN(s) • {localCacheStats.hits} hit(s) ({localCacheStats.hitRatePercent}%)
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1">
          <span className="text-[10px] font-bold uppercase text-on-surface-variant block">
            Produtos no Catálogo GTIN
          </span>
          <strong className="text-xl font-extrabold text-on-surface block">
            {stats.totalCatalogo}
          </strong>
          <span className="text-[10px] text-on-surface-variant block">
            Únicos por GTIN (zeros preservados)
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1">
          <span className="text-[10px] font-bold uppercase text-on-surface-variant block">
            Alertas Auth / Não Encontrados
          </span>
          <strong
            className={`text-xl font-extrabold block ${
              stats.authErrorsCount > 0 ? 'text-error' : 'text-on-surface'
            }`}
          >
            {stats.authErrorsCount} / {stats.notFoundCount}
          </strong>
          <span className="text-[10px] text-on-surface-variant block">
            {stats.quotaErrorsCount} bloqueio(s) de franquia
          </span>
        </div>
      </div>

      {/* Gráfico de Linha Interativo (Recharts) - Consumo Diário de Créditos */}
      <AdminGtinDailyChart
        data={dailyConsumption}
        daysWindow={daysWindow}
        loading={loading}
        onChangeDays={(nextDays) => {
          setDaysWindow(nextDays);
          void loadGtinData(searchQuery, nextDays);
        }}
      />

      {/* Cards dos 3 Provedores Prioritários */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {providers.map((p) => {
          const draft = quotaDrafts[p.provider] || {
            limiteDiario: p.limiteDiario,
            limiteMensal: p.limiteMensal,
            prioridade: p.prioridade,
            ativo: p.ativo,
          };
          const dailyPct =
            p.limiteDiario > 0
              ? Math.min(100, Math.round((p.consumoDiario / p.limiteDiario) * 100))
              : 0;
          const monthlyPct =
            p.limiteMensal > 0
              ? Math.min(100, Math.round((p.consumoMensal / p.limiteMensal) * 100))
              : 0;

          return (
            <div
              key={p.provider}
              className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/30 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-primary text-white font-extrabold text-[10px]">
                      {draft.prioridade}º na Fila
                    </span>
                    <strong className="text-sm text-on-surface">{p.nomeExibicao}</strong>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    {p.tokenConfigurado ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed text-[10px] font-bold">
                        <KeyRound className="w-3 h-3" />
                        Token ENV Ativo
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                        <AlertTriangle className="w-3 h-3" />
                        Token Pendente no Servidor
                      </span>
                    )}
                    {p.ultimoStatusHttp && (
                      <span className="px-1.5 py-0.5 rounded bg-white border border-outline-variant/30 font-mono text-[10px]">
                        HTTP {p.ultimoStatusHttp}
                      </span>
                    )}
                  </div>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.ativo}
                    onChange={(e) =>
                      setQuotaDrafts((prev) => ({
                        ...prev,
                        [p.provider]: { ...draft, ativo: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 rounded text-primary"
                  />
                  <span>Ativa</span>
                </label>
              </div>

              {/* Barras de Consumo */}
              <div className="space-y-2 bg-white p-3 rounded-lg border border-outline-variant/20">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-on-surface-variant font-bold">Consumo Diário</span>
                    <span className="font-mono font-bold text-on-surface">
                      {p.consumoDiario} / {p.limiteDiario} ({dailyPct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-container rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        dailyPct >= 90 ? 'bg-error' : dailyPct >= 70 ? 'bg-amber-500' : 'bg-secondary'
                      }`}
                      style={{ width: `${dailyPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-on-surface-variant font-bold">Consumo Mensal</span>
                    <span className="font-mono font-bold text-on-surface">
                      {p.consumoMensal} / {p.limiteMensal} ({monthlyPct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-container rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        monthlyPct >= 90 ? 'bg-error' : 'bg-primary'
                      }`}
                      style={{ width: `${monthlyPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {p.ultimoErro && (
                <div className="p-2 rounded-lg bg-error-container/40 text-on-error-container text-[10px] font-semibold flex items-start gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{p.ultimoErro}</span>
                </div>
              )}

              {/* Edição de Limites e Prioridade */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-on-surface-variant mb-0.5">
                    Ordem
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={draft.prioridade}
                    onChange={(e) =>
                      setQuotaDrafts((prev) => ({
                        ...prev,
                        [p.provider]: { ...draft, prioridade: Number(e.target.value) },
                      }))
                    }
                    className="w-full bg-white px-2 py-1.5 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-on-surface-variant mb-0.5">
                    Limite/Dia
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.limiteDiario}
                    onChange={(e) =>
                      setQuotaDrafts((prev) => ({
                        ...prev,
                        [p.provider]: { ...draft, limiteDiario: Number(e.target.value) },
                      }))
                    }
                    className="w-full bg-white px-2 py-1.5 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-on-surface-variant mb-0.5">
                    Limite/Mês
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.limiteMensal}
                    onChange={(e) =>
                      setQuotaDrafts((prev) => ({
                        ...prev,
                        [p.provider]: { ...draft, limiteMensal: Number(e.target.value) },
                      }))
                    }
                    className="w-full bg-white px-2 py-1.5 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingProvider === p.provider}
                  onClick={() => void handleSaveProvider(p.provider, true)}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-surface-container border border-outline-variant/40 text-[11px] font-bold text-on-surface disabled:opacity-50"
                >
                  Zerar Dia
                </button>
                <button
                  type="button"
                  disabled={savingProvider === p.provider}
                  onClick={() => void handleSaveProvider(p.provider, false)}
                  className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingProvider === p.provider ? 'Salvando...' : 'Salvar Franquia'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Catálogo GTIN Salvo no Supabase + Edição Manual */}
      <div className="space-y-3 pt-2 border-t border-surface-container">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-primary" />
            <h4 className="font-extrabold text-sm text-on-surface">
              Catálogo Canônico GTIN Salvo no Supabase ({catalog.length})
            </h4>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar GTIN, produto ou marca..."
                className="pl-8 pr-3 py-1.5 bg-surface-container-low rounded-lg border border-outline-variant/40 text-xs w-60"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadGtinData(searchQuery, daysWindow)}
              className="px-3 py-1.5 rounded-lg bg-primary text-white font-bold text-xs"
            >
              Filtrar
            </button>
          </div>
        </div>

        {editingProduct && (
          <form
            onSubmit={handleSaveEditedProduct}
            className="p-4 rounded-xl bg-primary-fixed/30 border border-primary/40 space-y-3"
          >
            <div className="flex items-center justify-between">
              <strong className="text-xs font-extrabold text-primary flex items-center gap-1.5">
                <Edit3 className="w-4 h-4" />
                Editando GTIN {editingProduct.gtin} ({editingProduct.gtinTipo})
              </strong>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="text-xs font-bold text-on-surface-variant hover:text-on-surface"
              >
                Cancelar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">Nome</label>
                <input
                  type="text"
                  required
                  value={editingProduct.nome}
                  onChange={(e) => setEditingProduct({ ...editingProduct, nome: e.target.value })}
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">Marca</label>
                <input
                  type="text"
                  value={editingProduct.marca}
                  onChange={(e) => setEditingProduct({ ...editingProduct, marca: e.target.value })}
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">Categoria</label>
                <input
                  type="text"
                  value={editingProduct.categoria}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, categoria: e.target.value })
                  }
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">Peso</label>
                <input
                  type="text"
                  value={editingProduct.peso}
                  onChange={(e) => setEditingProduct({ ...editingProduct, peso: e.target.value })}
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">Embalagem</label>
                <input
                  type="text"
                  value={editingProduct.embalagem}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, embalagem: e.target.value })
                  }
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold uppercase mb-0.5">NCM</label>
                  <input
                    type="text"
                    maxLength={8}
                    value={editingProduct.ncm}
                    onChange={(e) => setEditingProduct({ ...editingProduct, ncm: e.target.value })}
                    className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase mb-0.5">CEST</label>
                  <input
                    type="text"
                    maxLength={7}
                    value={editingProduct.cest}
                    onChange={(e) => setEditingProduct({ ...editingProduct, cest: e.target.value })}
                    className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">Descrição</label>
                <input
                  type="text"
                  value={editingProduct.descricao}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, descricao: e.target.value })
                  }
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase mb-0.5">
                  Imagem HTTPS / Local
                </label>
                <input
                  type="text"
                  value={editingProduct.imagemUrl || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, imagemUrl: e.target.value })
                  }
                  className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingCatalog}
                className="px-4 py-2 rounded-lg bg-secondary text-white font-bold text-xs disabled:opacity-50"
              >
                {savingCatalog ? 'Salvando...' : 'Confirmar Edição no Catálogo'}
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
              <tr>
                <th className="p-2.5">GTIN (Zeros Preservados)</th>
                <th className="p-2.5">Produto / Marca</th>
                <th className="p-2.5">Peso / Embalagem</th>
                <th className="p-2.5">NCM / CEST</th>
                <th className="p-2.5">Origem dos Dados</th>
                <th className="p-2.5">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container">
              {catalog.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-4 text-center text-on-surface-variant">
                    Nenhum produto salvo em cache GTIN até o momento.
                  </td>
                </tr>
              ) : (
                catalog.slice(0, 15).map((item) => (
                  <tr key={item.gtin} className="hover:bg-surface-container-low/50">
                    <td className="p-2.5">
                      <span className="font-mono font-bold text-primary block">{item.gtin}</span>
                      <span className="text-[10px] text-on-surface-variant">{item.gtinTipo}</span>
                    </td>
                    <td className="p-2.5">
                      <strong className="text-on-surface block">{item.nome}</strong>
                      <span className="text-[10px] text-on-surface-variant">
                        {item.marca || 'Marca não informada'} • {item.categoria || 'Sem categoria'}
                      </span>
                    </td>
                    <td className="p-2.5 text-on-surface-variant">
                      <span className="block">{item.peso || '-'}</span>
                      <span className="text-[10px] block">{item.embalagem || '-'}</span>
                    </td>
                    <td className="p-2.5 font-mono text-[11px]">
                      <span className="block">NCM: {item.ncm || '-'}</span>
                      <span className="block text-on-surface-variant">
                        CEST: {item.cest || '-'}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <span className="px-2 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed font-bold text-[10px] inline-block">
                        {formatGtinOriginLabel(item.origemDados)}
                      </span>
                      {item.edicaoManual && (
                        <span className="block text-[9px] text-primary font-bold mt-0.5">
                          Editado manualmente
                        </span>
                      )}
                    </td>
                    <td className="p-2.5">
                      <button
                        type="button"
                        onClick={() => setEditingProduct(item)}
                        className="px-2.5 py-1 rounded bg-white border border-outline-variant/40 text-primary font-bold text-[11px] hover:bg-surface-container inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Editar</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Auditoria de Consultas GTIN (api_logs + barcode_api_logs) */}
      <div className="space-y-2.5 pt-2 border-t border-surface-container">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h4 className="font-extrabold text-sm text-on-surface">
            Histórico de Chamadas &amp; Auditoria GTIN
          </h4>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLogView('api_logs')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                logView === 'api_logs'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container-low text-on-surface-variant border-outline-variant/30 hover:text-on-surface'
              }`}
            >
              api_logs ({apiLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setLogView('detalhado')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                logView === 'detalhado'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container-low text-on-surface-variant border-outline-variant/30 hover:text-on-surface'
              }`}
            >
              Auditoria Detalhada ({logs.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {logView === 'api_logs' ? (
            <table className="w-full text-left">
              <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
                <tr>
                  <th className="p-2">GTIN</th>
                  <th className="p-2">Provider</th>
                  <th className="p-2">Status Code</th>
                  <th className="p-2">Latência</th>
                  <th className="p-2">User ID</th>
                  <th className="p-2">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {apiLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-on-surface-variant">
                      Nenhum registro em api_logs até o momento.
                    </td>
                  </tr>
                ) : (
                  apiLogs.slice(0, 20).map((item) => (
                    <tr key={item.id} className="hover:bg-surface-container-low/50">
                      <td className="p-2 font-mono font-bold text-primary">{item.gtin}</td>
                      <td className="p-2 font-semibold">{formatGtinOriginLabel(item.provider)}</td>
                      <td className="p-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                            item.statusCode >= 200 && item.statusCode < 300
                              ? 'bg-secondary-fixed text-on-secondary-fixed'
                              : item.statusCode === 401 || item.statusCode === 403 || item.statusCode === 429
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-surface-container text-on-surface-variant'
                          }`}
                        >
                          HTTP {item.statusCode}
                        </span>
                      </td>
                      <td className="p-2 font-mono text-[11px]">{item.latency} ms</td>
                      <td className="p-2 font-mono text-[10px] text-on-surface-variant">
                        {item.userId ? `${item.userId.slice(0, 8)}...` : 'Sistema / Anônimo'}
                      </td>
                      <td className="p-2 text-on-surface-variant whitespace-nowrap">
                        {new Date(item.timestamp).toLocaleString('pt-BR')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left">
              <thead className="bg-surface-container-low text-on-surface-variant uppercase font-bold text-[10px]">
                <tr>
                  <th className="p-2">GTIN</th>
                  <th className="p-2">Provedor / Fonte</th>
                  <th className="p-2">Resultado</th>
                  <th className="p-2">HTTP / Latência</th>
                  <th className="p-2">Mensagem</th>
                  <th className="p-2">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-on-surface-variant">
                      Nenhuma consulta GTIN registrada até o momento.
                    </td>
                  </tr>
                ) : (
                  logs.slice(0, 15).map((log) => (
                    <tr key={log.id} className="hover:bg-surface-container-low/50">
                      <td className="p-2 font-mono font-bold text-primary">
                        {log.gtin}
                        {log.gtinTipo && (
                          <span className="block text-[9px] font-normal text-on-surface-variant">
                            {log.gtinTipo}
                          </span>
                        )}
                      </td>
                      <td className="p-2 font-semibold">
                        {formatGtinOriginLabel(log.providerUtilizado)}
                        {log.cacheHit && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed text-[9px] font-bold">
                            CACHE
                          </span>
                        )}
                      </td>
                      <td className="p-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            log.encontrado
                              ? 'bg-secondary-fixed text-on-secondary-fixed'
                              : log.tipoResultado === 'erro_autenticacao' ||
                                log.tipoResultado === 'franquia_esgotada'
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-surface-container text-on-surface-variant'
                          }`}
                        >
                          {log.encontrado && <CheckCircle2 className="w-3 h-3" />}
                          {log.tipoResultado}
                        </span>
                      </td>
                      <td className="p-2 font-mono text-[11px]">
                        {log.statusHttp} • {log.latenciaMs} ms
                      </td>
                      <td className="p-2 text-on-surface-variant max-w-[260px] truncate">
                        {log.mensagem}
                      </td>
                      <td className="p-2 text-on-surface-variant whitespace-nowrap">
                        {new Date(log.criadoEm).toLocaleString('pt-BR')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

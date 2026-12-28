'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { useAuth } from '@/components/AuthProvider';
import { DemoBadge } from '@/components/DemoBadge';
import { DEMO_AD_PRICING_PLANS, DEMO_PAID_ANNOUNCEMENTS } from '@/lib/demo-data';

function formatCurrency(value: number): string {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}
import type {
  AdAnnouncementTarget,
  AdAnnouncementType,
  AdPricingPlan,
  PaidAnnouncement,
} from '@/lib/types';

interface PaidAdsMarketplaceSectionProps {
  mode: 'seller' | 'admin' | 'showcase';
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  aguardando_pagamento: {
    label: 'Aguardando PIX ao Marketplace',
    cls: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  pago_em_analise: {
    label: 'PIX Informado • Em Análise Admin',
    cls: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  ativo: {
    label: 'Ativo na Vitrine',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  pausado: {
    label: 'Pausado',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  expirado: {
    label: 'Expirado',
    cls: 'bg-slate-100 text-slate-500 border-slate-200',
  },
  rejeitado: {
    label: 'Rejeitado',
    cls: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

const TARGET_LABEL: Record<AdAnnouncementTarget, string> = {
  produto: 'Apenas Produtos',
  servico: 'Apenas Serviços B2B',
  ambos: 'Produtos & Serviços',
};

export function PaidAdsMarketplaceSection({ mode }: PaidAdsMarketplaceSectionProps) {
  const { envMode, isDemoMode } = useEnvironment();
  const { user, profile } = useAuth();

  const [plans, setPlans] = useState<AdPricingPlan[]>(DEMO_AD_PRICING_PLANS);
  const [announcements, setAnnouncements] = useState<PaidAnnouncement[]>(
    mode === 'showcase'
      ? DEMO_PAID_ANNOUNCEMENTS.filter((a) => a.status === 'ativo')
      : DEMO_PAID_ANNOUNCEMENTS
  );
  const [marketplacePixKey, setMarketplacePixKey] = useState('marketplace@varejistaonline.com.br');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Filtro Showcase
  const [tipoShowcaseFilter, setTipoShowcaseFilter] = useState<'todos' | AdAnnouncementType>('todos');

  // Formulário Modo Anunciante (Seller)
  const [tipo, setTipo] = useState<AdAnnouncementType>('produto');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [titulo, setTitulo] = useState('');
  const [categoria, setCategoria] = useState('Alimentos Secos & Mercearia');
  const [valorReferencia, setValorReferencia] = useState('');
  const [cidade, setCidade] = useState(profile?.endereco?.cidade || 'São Paulo');
  const [uf, setUf] = useState(profile?.endereco?.uf || 'SP');
  const [contatoComercial, setContatoComercial] = useState(
    profile?.telefone || profile?.email || ''
  );
  const [linkDestino, setLinkDestino] = useState('/catalogo');
  const [descricao, setDescricao] = useState('');
  const [createdPixBox, setCreatedPixBox] = useState<{
    codigoAnuncio: string;
    pixCopiaCola: string;
    valorPlano: number;
    pixReceiverKey: string;
  } | null>(null);

  // Controle Admin: edição/criação de plano
  const [adminPlanForm, setAdminPlanForm] = useState<{
    nome: string;
    tipoAlvo: AdAnnouncementTarget;
    duracaoDias: string;
    preco: string;
    descricao: string;
  }>({
    nome: '',
    tipoAlvo: 'ambos',
    duracaoDias: '30',
    preco: '99.90',
    descricao: '',
  });
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editPlanPrice, setEditPlanPrice] = useState('');
  const [editPlanDays, setEditPlanDays] = useState('');
  const [adminStatusFilter, setAdminStatusFilter] = useState<string>('todos');

  const authHeaders = useMemo<Record<string, string>>(
    () => ({ 'Content-Type': 'application/json' }),
    []
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const scopeParam = mode === 'admin' ? 'admin' : mode === 'seller' ? 'mine' : 'public';
      const effectiveScope =
        mode === 'seller' && (!user || isDemoMode) ? 'public' : scopeParam;
      const effectiveEnv = mode === 'admin' ? (isDemoMode ? 'modelo' : 'all') : envMode;

      const res = await fetch(
        `/api/anuncios?env=${encodeURIComponent(effectiveEnv)}&scope=${encodeURIComponent(effectiveScope)}`,
        { cache: 'no-store' }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          plans?: AdPricingPlan[];
          announcements?: PaidAnnouncement[];
          marketplacePixKey?: string;
        };
        if (Array.isArray(data.plans) && data.plans.length > 0) {
          setPlans(data.plans);
        }
        if (Array.isArray(data.announcements)) {
          setAnnouncements(data.announcements);
        }
        if (data.marketplacePixKey) {
          setMarketplacePixKey(data.marketplacePixKey);
        }
      }
    } catch {
      // Fallback para dados demo locais quando offline
    } finally {
      setLoading(false);
    }
  }, [envMode, isDemoMode, mode, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (profile?.endereco?.cidade && !cidade) setCidade(profile.endereco.cidade);
    if (profile?.endereco?.uf && !uf) setUf(profile.endereco.uf);
    if ((profile?.telefone || profile?.email) && !contatoComercial) {
      setContatoComercial(profile.telefone || profile.email || '');
    }
  }, [profile, cidade, uf, contatoComercial]);

  const compatiblePlans = useMemo(
    () => plans.filter((p) => p.ativo && (p.tipoAlvo === 'ambos' || p.tipoAlvo === tipo)),
    [plans, tipo]
  );

  useEffect(() => {
    if (compatiblePlans.length > 0 && !compatiblePlans.some((p) => p.id === selectedPlanId)) {
      const preferred = compatiblePlans.find((p) => p.destaque) || compatiblePlans[0];
      setSelectedPlanId(preferred.id);
    }
  }, [compatiblePlans, selectedPlanId]);

  const selectedPlan = useMemo(
    () => compatiblePlans.find((p) => p.id === selectedPlanId) || compatiblePlans[0] || null,
    [compatiblePlans, selectedPlanId]
  );

  async function handleCreatePaidAd(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (isDemoMode) {
      setFeedback({
        type: 'error',
        text: 'Você está no Ambiente Modelo (simulação). Troque para o Ambiente Original no seletor do topo para contratar um anúncio real com cobrança PIX ao Marketplace.',
      });
      return;
    }

    if (!user) {
      setFeedback({
        type: 'error',
        text: 'Faça login com sua conta de Vendedor, Anunciante ou Empresa para publicar e gerar o PIX do anúncio.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/anuncios', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          planId: selectedPlan?.id,
          tipo,
          titulo,
          categoria,
          valorReferencia: valorReferencia.trim() ? Number(valorReferencia) : null,
          cidade,
          uf,
          contatoComercial,
          linkDestino,
          descricao,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        motivos?: string[];
        message?: string;
        announcement?: PaidAnnouncement;
        pixCopiaCola?: string;
        valorPlano?: number;
        pixReceiverKey?: string;
      };

      if (!res.ok) {
        const extra = json.motivos?.length ? ` (${json.motivos.join(' | ')})` : '';
        setFeedback({ type: 'error', text: `${json.error || 'Erro ao contratar anúncio.'}${extra}` });
        return;
      }

      if (json.announcement && json.pixCopiaCola) {
        setCreatedPixBox({
          codigoAnuncio: json.announcement.codigoAnuncio,
          pixCopiaCola: json.pixCopiaCola,
          valorPlano: json.valorPlano ?? json.announcement.valorPlanoPago,
          pixReceiverKey: json.pixReceiverKey || marketplacePixKey,
        });
      }
      setFeedback({
        type: 'success',
        text: json.message || 'Anúncio criado! Pague o PIX ao Marketplace para ativar.',
      });
      setTitulo('');
      setDescricao('');
      setValorReferencia('');
      await loadData();
    } catch {
      setFeedback({ type: 'error', text: 'Falha de comunicação ao enviar anúncio.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAnnouncementAction(id: string, action: string) {
    if (isDemoMode) {
      setFeedback({
        type: 'error',
        text: 'Ações sobre anúncios no Ambiente Modelo são apenas ilustrativas. Troque para Ambiente Original para gerenciar registros reais.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/anuncios', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ entity: 'announcement', id, action }),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Erro ao atualizar anúncio.' });
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'Anúncio atualizado.' });
      await loadData();
    } catch {
      setFeedback({ type: 'error', text: 'Falha de rede ao atualizar anúncio.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteAnnouncement(id: string) {
    if (isDemoMode) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/anuncios?entity=announcement&id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Não foi possível excluir.' });
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'Anúncio removido.' });
      await loadData();
    } catch {
      setFeedback({ type: 'error', text: 'Erro de rede ao excluir anúncio.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    if (isDemoMode) {
      setFeedback({
        type: 'error',
        text: 'Troque para o Ambiente Original para salvar alterações na Tabela de Preços real.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/anuncios', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          entity: 'plan',
          action: 'create',
          nome: adminPlanForm.nome,
          tipoAlvo: adminPlanForm.tipoAlvo,
          duracaoDias: Number(adminPlanForm.duracaoDias),
          preco: Number(adminPlanForm.preco),
          descricao: adminPlanForm.descricao,
        }),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Falha ao criar plano.' });
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'Plano criado na Tabela de Preços!' });
      setAdminPlanForm({ nome: '', tipoAlvo: 'ambos', duracaoDias: '30', preco: '99.90', descricao: '' });
      await loadData();
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao comunicar com /api/anuncios.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSavePlanEdit(plan: AdPricingPlan, extra?: { ativo?: boolean; destaque?: boolean }) {
    if (isDemoMode) {
      setFeedback({
        type: 'error',
        text: 'Altere para Ambiente Original para salvar a Tabela de Preços no banco de dados.',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        entity: 'plan',
        action: 'update',
        id: plan.id,
      };
      if (editingPlanId === plan.id) {
        payload.preco = Number(editPlanPrice || plan.preco);
        payload.duracaoDias = Number(editPlanDays || plan.duracaoDias);
      }
      if (extra?.ativo !== undefined) payload.ativo = extra.ativo;
      if (extra?.destaque !== undefined) payload.destaque = extra.destaque;

      const res = await fetch('/api/anuncios', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Falha ao editar plano.' });
        return;
      }
      setEditingPlanId(null);
      setFeedback({ type: 'success', text: json.message || 'Plano atualizado.' });
      await loadData();
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao atualizar plano.' });
    } finally {
      setSubmitting(false);
    }
  }

  // =========================================================================
  // MODO SHOWCASE (Vitrine pública na Home)
  // =========================================================================
  if (mode === 'showcase') {
    const visibleAds = announcements.filter((a) => {
      if (a.status !== 'ativo') return false;
      if (tipoShowcaseFilter === 'todos') return true;
      return a.tipo === tipoShowcaseFilter;
    });

    return (
      <section id="vitrine-anuncios" className="py-14 bg-white border-t border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 px-3 py-1 text-[11px] font-bold uppercase tracking-wider">
                  <span className="material-symbols-outlined text-sm">campaign</span>
                  Vitrine Patrocinada • Produtos & Serviços B2B
                </span>
                {isDemoMode && <DemoBadge label="Anúncios Modelo" />}
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Anunciantes de Produtos & Serviços Parceiros
              </h2>
              <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                Espaço pago diretamente ao Marketplace com planos controlados pelo Painel
                Administrativo. Divulgue fretes, insumos, embalagens ou ofertas em destaque.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['todos', 'produto', 'servico'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTipoShowcaseFilter(f)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors ${
                    tipoShowcaseFilter === f
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {f === 'todos' ? 'Todos' : f === 'produto' ? 'Produtos' : 'Serviços B2B'}
                </button>
              ))}
              <Link
                href="/painel/fornecedor#anuncios-pagos"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold px-4 py-2 shadow-sm transition-colors"
              >
                <span className="material-symbols-outlined text-base">add_business</span>
                Anunciar Aqui (Ver Tabela)
              </Link>
            </div>
          </div>

          {visibleAds.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
              <p className="text-sm font-bold text-slate-700">
                Nenhum anúncio pago ativo nesta seleção no momento.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Contrate um plano de produto ou serviço no Painel do Vendedor para aparecer aqui.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {visibleAds.map((ad) => (
                <article
                  key={ad.id}
                  className="rounded-2xl border border-amber-200/80 bg-gradient-to-b from-amber-50/40 to-white overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          ad.tipo === 'servico'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        <span className="material-symbols-outlined text-xs">
                          {ad.tipo === 'servico' ? 'local_shipping' : 'inventory_2'}
                        </span>
                        {ad.tipo === 'servico' ? 'Serviço B2B' : 'Produto'}
                      </span>
                      <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                        {ad.codigoAnuncio}
                      </span>
                    </div>

                    <div className="px-5 pb-4">
                      <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                        {ad.titulo}
                      </h3>
                      <p className="text-[11px] font-semibold text-slate-500 mt-1">
                        {ad.anuncianteNome || 'Anunciante Verificado'} • {ad.cidade}/{ad.uf}
                      </p>
                      <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">
                        {ad.descricao}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                        {ad.categoria}
                      </p>
                      {ad.valorReferencia ? (
                        <p className="text-sm font-extrabold text-primary">
                          Ref. {formatCurrency(ad.valorReferencia)}
                        </p>
                      ) : (
                        <p className="text-xs font-bold text-slate-700">Sob consulta direta</p>
                      )}
                    </div>

                    <div className="text-right">
                      <p className="text-[11px] font-bold text-slate-800 max-w-[170px] truncate">
                        {ad.contatoComercial}
                      </p>
                      {ad.linkDestino && (
                        <Link
                          href={ad.linkDestino}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline mt-0.5"
                        >
                          Acessar oferta
                          <span className="material-symbols-outlined text-xs">arrow_forward</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  // =========================================================================
  // MODO ADMIN (Tabela de Preços + Controle de Anúncios Pagos no Painel Master)
  // =========================================================================
  if (mode === 'admin') {
    const filteredAds = announcements.filter((a) =>
      adminStatusFilter === 'todos' ? true : a.status === adminStatusFilter
    );
    const totalRecebido = announcements
      .filter((a) => a.status === 'ativo' || a.status === 'pago_em_analise')
      .reduce((acc, a) => acc + Number(a.valorPlanoPago || 0), 0);
    const aguardandoAnalise = announcements.filter((a) => a.status === 'pago_em_analise').length;

    return (
      <section
        id="controle-anuncios"
        className="bg-surface-container-lowest rounded-xl border border-slate-200 p-6 shadow-sm space-y-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="material-symbols-outlined text-amber-600">campaign</span>
              <h2 className="text-lg font-extrabold text-slate-900">
                Tabela de Preços & Controle de Anúncios Pagos (Produtos e Serviços)
              </h2>
              {isDemoMode && <DemoBadge label="Simulação Modelo" />}
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Defina os valores cobrados diretamente ao Marketplace por anúncios pagos e aprove o PIX
              dos anunciantes antes da publicação na vitrine.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-right">
              <p className="text-[10px] font-bold uppercase text-emerald-700">
                Receita Anúncios ({isDemoMode ? 'Modelo' : 'Real + Demo'})
              </p>
              <p className="text-sm font-extrabold text-emerald-900">
                {formatCurrency(totalRecebido)}
              </p>
            </div>
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2 text-right">
              <p className="text-[10px] font-bold uppercase text-sky-700">PIX em Análise</p>
              <p className="text-sm font-extrabold text-sky-900">{aguardandoAnalise}</p>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl border p-3 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Tabela de Preços Editável */}
        <div>
          <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2">
            <span className="material-symbols-outlined text-base text-primary">price_change</span>
            Tabela de Preços de Anúncios (Chave PIX Marketplace: {marketplacePixKey})
          </h3>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="py-2.5 px-3 font-bold">Plano</th>
                  <th className="py-2.5 px-3 font-bold">Alvo</th>
                  <th className="py-2.5 px-3 font-bold">Duração</th>
                  <th className="py-2.5 px-3 font-bold">Valor (R$)</th>
                  <th className="py-2.5 px-3 font-bold">Status</th>
                  <th className="py-2.5 px-3 font-bold text-right">Ações Master</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {plans.map((plan) => {
                  const isEditing = editingPlanId === plan.id;
                  return (
                    <tr key={plan.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900">{plan.nome}</p>
                        <p className="text-[11px] text-slate-500 line-clamp-1">{plan.descricao}</p>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700">
                        {TARGET_LABEL[plan.tipoAlvo]}
                      </td>
                      <td className="py-2.5 px-3">
                        {isEditing ? (
                          <input
                            type="number"
                            min={1}
                            value={editPlanDays}
                            onChange={(e) => setEditPlanDays(e.target.value)}
                            className="w-20 rounded border border-slate-300 px-2 py-1 text-xs font-bold"
                          />
                        ) : (
                          <span className="font-bold">{plan.duracaoDias} dias</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={editPlanPrice}
                            onChange={(e) => setEditPlanPrice(e.target.value)}
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-xs font-bold"
                          />
                        ) : (
                          <span className="font-extrabold text-primary">
                            {formatCurrency(plan.preco)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            plan.ativo
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {plan.ativo ? 'Ativo' : 'Oculto'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleSavePlanEdit(plan)}
                              className="rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-bold hover:bg-emerald-700"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPlanId(null)}
                              className="rounded-lg bg-slate-200 text-slate-700 px-2.5 py-1 text-[11px] font-bold"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPlanId(plan.id);
                                setEditPlanPrice(String(plan.preco));
                                setEditPlanDays(String(plan.duracaoDias));
                              }}
                              className="rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 px-2.5 py-1 text-[11px] font-bold"
                            >
                              Alterar Valor
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleSavePlanEdit(plan, { ativo: !plan.ativo })}
                              className="rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-2.5 py-1 text-[11px] font-bold"
                            >
                              {plan.ativo ? 'Desativar' : 'Ativar'}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Novo Plano na Tabela de Preços */}
          <form
            onSubmit={handleCreatePlan}
            className="mt-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200"
          >
            <input
              type="text"
              required
              placeholder="Nome do novo plano..."
              value={adminPlanForm.nome}
              onChange={(e) => setAdminPlanForm((p) => ({ ...p, nome: e.target.value }))}
              className="md:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <select
              value={adminPlanForm.tipoAlvo}
              onChange={(e) =>
                setAdminPlanForm((p) => ({ ...p, tipoAlvo: e.target.value as AdAnnouncementTarget }))
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="ambos">Produtos & Serviços</option>
              <option value="produto">Apenas Produtos</option>
              <option value="servico">Apenas Serviços B2B</option>
            </select>
            <input
              type="number"
              min={1}
              required
              placeholder="Dias"
              value={adminPlanForm.duracaoDias}
              onChange={(e) => setAdminPlanForm((p) => ({ ...p, duracaoDias: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <input
              type="number"
              step="0.01"
              min={0}
              required
              placeholder="Preço R$"
              value={adminPlanForm.preco}
              onChange={(e) => setAdminPlanForm((p) => ({ ...p, preco: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-bold px-3 py-1.5 transition-colors"
            >
              + Adicionar Plano
            </button>
          </form>
        </div>

        {/* Lista e Aprovação de Anúncios Pagos */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <span className="material-symbols-outlined text-base text-amber-600">fact_check</span>
              Anúncios Contratados ({filteredAds.length})
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'todos', label: 'Todos' },
                { key: 'pago_em_analise', label: 'PIX p/ Aprovar' },
                { key: 'aguardando_pagamento', label: 'Aguardando PIX' },
                { key: 'ativo', label: 'Ativos' },
                { key: 'pausado', label: 'Pausados' },
              ].map((st) => (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setAdminStatusFilter(st.key)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                    adminStatusFilter === st.key
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {filteredAds.length === 0 ? (
            <p className="text-xs text-slate-500 p-4 rounded-xl bg-slate-50 border border-slate-200">
              Nenhum anúncio nesta situação.
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredAds.map((ad) => {
                const st = STATUS_BADGE[ad.status] || STATUS_BADGE.aguardando_pagamento;
                return (
                  <div
                    key={ad.id}
                    className="rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-500">
                          {ad.codigoAnuncio}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                          {st.label}
                        </span>
                        <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase">
                          {ad.tipo}
                        </span>
                        {ad.isDemo && <DemoBadge label="Demo" />}
                      </div>
                      <p className="text-sm font-bold text-slate-900">{ad.titulo}</p>
                      <p className="text-xs text-slate-600">
                        Anunciante: <strong>{ad.anuncianteNome || 'Conta B2B'}</strong> • Plano:{' '}
                        <strong>{formatCurrency(ad.valorPlanoPago)}</strong> ({ad.duracaoDias} dias) •{' '}
                        {ad.cidade}/{ad.uf} • {ad.contatoComercial}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!ad.isDemo && (ad.status === 'pago_em_analise' || ad.status === 'aguardando_pagamento') && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleAnnouncementAction(ad.id, 'confirmar_pagamento_e_ativar')}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-[11px] font-bold"
                        >
                          Confirmar PIX & Ativar
                        </button>
                      )}
                      {!ad.isDemo && ad.status === 'ativo' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleAnnouncementAction(ad.id, 'pausar')}
                          className="rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 px-3 py-1.5 text-[11px] font-bold"
                        >
                          Pausar
                        </button>
                      )}
                      {!ad.isDemo && ad.status === 'pausado' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleAnnouncementAction(ad.id, 'reativar')}
                          className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 text-[11px] font-bold"
                        >
                          Reativar
                        </button>
                      )}
                      {!ad.isDemo && ad.status !== 'rejeitado' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleAnnouncementAction(ad.id, 'rejeitar')}
                          className="rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3 py-1.5 text-[11px] font-bold"
                        >
                          Rejeitar
                        </button>
                      )}
                      {!ad.isDemo && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleDeleteAnnouncement(ad.id)}
                          className="rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700 px-2.5 py-1.5 text-[11px] font-bold"
                        >
                          Excluir
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  }

  // =========================================================================
  // MODO SELLER / ANUNCIANTE (Painel do Vendedor #anuncios-pagos)
  // =========================================================================
  return (
    <section
      id="anuncios-pagos"
      className="bg-white rounded-2xl border border-amber-200 shadow-sm overflow-hidden"
    >
      <div className="bg-gradient-to-r from-amber-50 via-white to-emerald-50 border-b border-amber-200/80 px-6 py-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 text-white px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              Modo 2 • Anunciante Pago
            </span>
            {isDemoMode && <DemoBadge label="Tabela Modelo" />}
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 mt-1.5">
            Anúncios Pagos de Produtos ou Serviços (Cobrança Direta ao Marketplace)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
            Escolha um plano na Tabela de Preços oficial, informe os dados do seu produto ou serviço
            B2B e pague via PIX diretamente ao Marketplace para aparecer na vitrine principal.
          </p>
        </div>

        <div className="rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-xs shrink-0">
          <p className="text-[10px] uppercase font-bold text-amber-800">Recebedor Direto Marketplace</p>
          <p className="font-mono font-bold text-slate-900">{marketplacePixKey}</p>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {feedback && (
          <div
            className={`rounded-xl border p-3.5 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Tabela de Preços para o Anunciante */}
        <div>
          <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-base text-amber-600">payments</span>
            Tabela de Preços Vigente
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {plans
              .filter((p) => p.ativo)
              .map((plan) => {
                const isSelected = selectedPlan?.id === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => {
                      if (plan.tipoAlvo !== 'ambos') {
                        setTipo(plan.tipoAlvo);
                      }
                      setSelectedPlanId(plan.id);
                    }}
                    className={`text-left rounded-xl border p-4 transition-all flex flex-col justify-between ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/40 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-amber-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {TARGET_LABEL[plan.tipoAlvo]}
                        </span>
                        {plan.destaque && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500 text-white">
                            Mais Popular
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-extrabold text-slate-900 mt-2">{plan.nome}</p>
                      <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                        {plan.descricao}
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-200/70 flex items-baseline justify-between">
                      <span className="text-lg font-extrabold text-primary">
                        {formatCurrency(plan.preco)}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {plan.duracaoDias} dias
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        </div>

        {/* QR Code PIX Gerado imediatamente após contratação */}
        {createdPixBox && (
          <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-5 flex flex-col md:flex-row items-center gap-6">
            <div className="bg-white p-3 rounded-xl border border-emerald-200 shadow-sm shrink-0">
              <QRCodeSVG value={createdPixBox.pixCopiaCola} size={136} />
            </div>
            <div className="space-y-2 flex-1 min-w-0">
              <span className="inline-flex rounded-full bg-emerald-600 text-white px-2.5 py-0.5 text-[10px] font-bold uppercase">
                PIX Direto ao Marketplace • {createdPixBox.codigoAnuncio}
              </span>
              <p className="text-base font-extrabold text-slate-900">
                Valor a pagar: {formatCurrency(createdPixBox.valorPlano)} → Chave{' '}
                {createdPixBox.pixReceiverKey}
              </p>
              <div className="flex flex-wrap gap-2 items-center">
                <input
                  readOnly
                  value={createdPixBox.pixCopiaCola}
                  className="flex-1 min-w-[220px] rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(createdPixBox.pixCopiaCola)}
                  className="rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-bold"
                >
                  Copiar PIX
                </button>
              </div>
              <p className="text-[11px] text-emerald-900">
                Após transferir, clique em &quot;Informar Pagamento PIX&quot; abaixo para o Admin
                Master liberar na vitrine.
              </p>
            </div>
          </div>
        )}

        {/* Formulário de Publicação Paga */}
        <form
          onSubmit={handleCreatePaidAd}
          className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              Publicar Novo Anúncio Pago (Produto ou Serviço)
            </h3>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
              {(['produto', 'servico'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTipo(t)}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                    tipo === t ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t === 'produto' ? 'Anunciar Produto' : 'Anunciar Serviço B2B'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Título do Anúncio *
              </label>
              <input
                type="text"
                required
                placeholder={
                  tipo === 'servico'
                    ? 'Ex: Frete Frigorificado SP/MG ou Manutenção de Câmara Fria'
                    : 'Ex: Sacaria de Feijão Carioca Tipo 1 — Pronta Entrega Mercearias'
                }
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Plano Selecionado *
              </label>
              <select
                value={selectedPlan?.id || ''}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {compatiblePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome} — {formatCurrency(p.preco)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Categoria *</label>
              <input
                type="text"
                required
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder="Ex: Cerealista, Transporte Refrigerado, Embalagens"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Valor de Referência R$ (opcional)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={valorReferencia}
                onChange={(e) => setValorReferencia(e.target.value)}
                placeholder="Ex: 189.90"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Cidade *</label>
                <input
                  type="text"
                  required
                  value={cidade}
                  onChange={(e) => setCidade(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">UF *</label>
                <input
                  type="text"
                  maxLength={2}
                  required
                  value={uf}
                  onChange={(e) => setUf(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs uppercase text-center font-bold"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Contato Comercial (WhatsApp / Telefone / E-mail) *
              </label>
              <input
                type="text"
                required
                value={contatoComercial}
                onChange={(e) => setContatoComercial(e.target.value)}
                placeholder="(11) 99999-0000 • vendas@suaempresa.com.br"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Link Interno / Oferta
              </label>
              <input
                type="text"
                value={linkDestino}
                onChange={(e) => setLinkDestino(e.target.value)}
                placeholder="/catalogo ou /fretes"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Descrição Completa do Produto ou Serviço *
              </label>
              <textarea
                rows={2}
                required
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Detalhe condições de atendimento, cobertura regional, quantidade mínima para mercearias ou escopo técnico do serviço..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-slate-600">
              Valor do plano selecionado:{' '}
              <strong className="text-primary">
                {selectedPlan ? `${formatCurrency(selectedPlan.preco)} (${selectedPlan.duracaoDias} dias)` : '—'}
              </strong>{' '}
              pago diretamente ao Marketplace.
            </p>
            <button
              type="submit"
              disabled={submitting || !selectedPlan}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold px-5 py-2.5 shadow-sm transition-colors"
            >
              <span className="material-symbols-outlined text-base">qr_code_2</span>
              {submitting ? 'Gerando PIX...' : 'Contratar Anúncio & Gerar PIX Marketplace'}
            </button>
          </div>
        </form>

        {/* Lista dos Anúncios do Anunciante (ou Demo no Modelo) */}
        <div>
          <h3 className="text-sm font-bold text-slate-800 mb-2.5">
            {isDemoMode ? 'Exemplos de Anúncios Pagos (Ambiente Modelo)' : 'Meus Anúncios Contratados'}
          </h3>
          {loading ? (
            <p className="text-xs text-slate-500">Carregando tabela de preços e anúncios...</p>
          ) : announcements.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
              Você ainda não possui anúncios contratados no Ambiente Original.
            </p>
          ) : (
            <div className="space-y-2.5">
              {announcements.map((ad) => {
                const st = STATUS_BADGE[ad.status] || STATUS_BADGE.aguardando_pagamento;
                return (
                  <div
                    key={ad.id}
                    className="rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-500">
                          {ad.codigoAnuncio}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                          {st.label}
                        </span>
                        <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase">
                          {ad.tipo}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 mt-1">{ad.titulo}</p>
                      <p className="text-xs text-slate-500">
                        Plano: {formatCurrency(ad.valorPlanoPago)} ({ad.duracaoDias}d) • {ad.cidade}/{ad.uf}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!ad.isDemo && ad.status === 'aguardando_pagamento' && (
                        <>
                          {ad.pixCopiaCola && (
                            <button
                              type="button"
                              onClick={() =>
                                setCreatedPixBox({
                                  codigoAnuncio: ad.codigoAnuncio,
                                  pixCopiaCola: ad.pixCopiaCola || '',
                                  valorPlano: ad.valorPlanoPago,
                                  pixReceiverKey: marketplacePixKey,
                                })
                              }
                              className="rounded-lg bg-slate-900 text-white px-3 py-1.5 text-[11px] font-bold"
                            >
                              Ver QR Code PIX
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleAnnouncementAction(ad.id, 'informar_pagamento')}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-[11px] font-bold"
                          >
                            Já Paguei via PIX
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDeleteAnnouncement(ad.id)}
                            className="rounded-lg bg-rose-50 text-rose-700 border border-rose-200 px-3 py-1.5 text-[11px] font-bold"
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                      {!ad.isDemo && ad.status === 'ativo' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleAnnouncementAction(ad.id, 'pausar')}
                          className="rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-1.5 text-[11px] font-bold"
                        >
                          Pausar Anúncio
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

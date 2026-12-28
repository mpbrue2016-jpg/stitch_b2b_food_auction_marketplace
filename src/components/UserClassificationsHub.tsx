'use client';

import React from 'react';
import Link from 'next/link';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { DemoBadge } from '@/components/DemoBadge';

interface ClassificationCard {
  id: string;
  perfilKey: string;
  badge: string;
  titulo: string;
  subtitulo: string;
  descricao: string;
  corCard: string;
  corBadge: string;
  destaques: string[];
  primaryAction: { label: string; href: string; icon: string };
  secondaryActions: Array<{ label: string; href: string; icon: string }>;
}

const CLASSIFICATION_GROUPS: ClassificationCard[] = [
  {
    id: 'pequeno-comercio',
    perfilKey: 'comprador',
    badge: 'Modo 1 • Pequeno Comércio & MEI',
    titulo: 'Mercearias, Cerealistas & MEI',
    subtitulo: 'Compras fracionadas, pequenos lances e liquidação sem mensalidade',
    descricao:
      'Pensado para minimercados, sacolões, empórios e MEIs comprarem lotes acessíveis ou liquidarem sobras de estoque rapidamente.',
    corCard: 'border-emerald-200 bg-gradient-to-br from-white to-emerald-50/50',
    corBadge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    destaques: [
      'Sem exigência de carreta fechada (lotes unitários/fardos)',
      'Pequenos lances com incremento reduzido',
      'Liquidação de sobra de estoque sem taxa de anúncio',
    ],
    primaryAction: {
      label: 'Comprar & Dar Pequenos Lances',
      href: '/leiloes?filtro=pequenos_mercados',
      icon: 'gavel',
    },
    secondaryActions: [
      {
        label: 'Liquidar Estoque Parado',
        href: '/produtos/novo?modelo=pequeno_mercado',
        icon: 'inventory_2',
      },
      {
        label: 'Cadastrar Mercearia / MEI',
        href: '/cadastro?perfil=comprador&tipo=PJ',
        icon: 'storefront',
      },
    ],
  },
  {
    id: 'industria-fornecedor',
    perfilKey: 'fornecedor',
    badge: 'Modo Indústria • Escala Atacado',
    titulo: 'Fornecedor & Indústria Alimentícia',
    subtitulo: 'Escoamento de paletes fechados, safras e lotes com GTIN/ANVISA',
    descricao:
      'Indústrias, distribuidoras e grandes cerealistas operam pregões eletrônicos, vendas diretas e agendamento de docas com escrow garantido.',
    corCard: 'border-sky-200 bg-gradient-to-br from-white to-sky-50/50',
    corBadge: 'bg-sky-100 text-sky-800 border-sky-200',
    destaques: [
      'Leilão reverso/ascendente com repasse D+0',
      'Validação automática GTIN/EAN, NCM e shelf life FEFO',
      'Gestão completa de pedidos, docas e NF-e/DANFE',
    ],
    primaryAction: {
      label: 'Abrir Painel do Vendedor',
      href: '/painel/fornecedor',
      icon: 'factory',
    },
    secondaryActions: [
      {
        label: 'Publicar Lote Industrial',
        href: '/produtos/novo?modelo=industria',
        icon: 'add_box',
      },
      {
        label: 'Cadastrar Indústria',
        href: '/cadastro?perfil=fornecedor&tipo=PJ',
        icon: 'domain_add',
      },
    ],
  },
  {
    id: 'anunciante-marketplace',
    perfilKey: 'anunciante',
    badge: 'Modo 2 • Anúncios Pagos ao Marketplace',
    titulo: 'Anunciante de Produtos & Serviços',
    subtitulo: 'Tabela de preços própria com cobrança direta PIX ao Marketplace',
    descricao:
      'Para quem deseja anunciar produtos em destaque ou serviços B2B (frete refrigerado, embalagens, manutenção, consultoria sanitária) pagos por plano.',
    corCard: 'border-amber-200 bg-gradient-to-br from-white to-amber-50/60',
    corBadge: 'bg-amber-100 text-amber-900 border-amber-300',
    destaques: [
      'Planos de 7 ou 30 dias configurados pelo Admin Master',
      'Pagamento direto via PIX ao Marketplace (sem intermediários)',
      'Vitrine dedicada de Produtos e Serviços na Home e Catálogo',
    ],
    primaryAction: {
      label: 'Contratar Anúncio & Tabela de Preços',
      href: '/painel/fornecedor#anuncios-pagos',
      icon: 'campaign',
    },
    secondaryActions: [
      {
        label: 'Ver Anúncios Ativos',
        href: '/#vitrine-anuncios',
        icon: 'visibility',
      },
      {
        label: 'Cadastrar Anunciante',
        href: '/cadastro?perfil=anunciante',
        icon: 'badge',
      },
    ],
  },
  {
    id: 'empresa-e-pf',
    perfilKey: 'empresa_pf',
    badge: 'Perfis Independentes • CPF & CNPJ',
    titulo: 'Empresa Independente & Pessoa Física',
    subtitulo: 'Qualificação separada por classificação sem conflito de documento',
    descricao:
      'O mesmo CNPJ ou CPF pode atuar em classificações distintas (Comprador, Fornecedor, Anunciante ou Empresa) mantendo cadastro e histórico independentes.',
    corCard: 'border-indigo-200 bg-gradient-to-br from-white to-indigo-50/40',
    corBadge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    destaques: [
      'Validação em tempo real Receita Federal (bloqueia CNPJ baixado)',
      'Separação técnica de Pessoa Jurídica (PJ) e Pessoa Física (PF)',
      'Painel do Comprador com carteira, lances e carrinho B2B',
    ],
    primaryAction: {
      label: 'Painel do Comprador',
      href: '/painel/comprador',
      icon: 'shopping_bag',
    },
    secondaryActions: [
      {
        label: 'Cadastro Empresa (CNPJ)',
        href: '/cadastro?perfil=empresa&tipo=PJ',
        icon: 'apartment',
      },
      {
        label: 'Cadastro Pessoa Física (CPF)',
        href: '/cadastro?perfil=pessoa_fisica&tipo=PF',
        icon: 'person',
      },
    ],
  },
];

export function UserClassificationsHub({ compact = false }: { compact?: boolean }) {
  const { isDemoMode } = useEnvironment();

  return (
    <section
      id="classificacoes-usuarios"
      className="bg-surface-container-low border-y border-slate-200/80 py-14"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-8">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 text-primary px-3 py-1 text-[11px] font-bold uppercase tracking-wider">
                <span className="material-symbols-outlined text-sm">hub</span>
                Central Unificada de Classificações
              </span>
              {isDemoMode && <DemoBadge label="Visualização Ambiente Modelo" />}
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
              Usuários Separados por Classificação & Principais Ações
            </h2>
            <p className="text-sm text-on-surface-variant max-w-3xl mt-1">
              Cada perfil opera com regras próprias, botões de acesso rápido e autonomia total entre
              pequenos comércios/MEI, indústrias, anunciantes pagos e gestão administrativa.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/painel/admin"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-4 py-2.5 shadow-sm transition-colors"
            >
              <span className="material-symbols-outlined text-base">admin_panel_settings</span>
              Painel Admin Master & Controle
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 hover:border-primary/40 text-slate-700 text-xs font-bold px-4 py-2.5 transition-colors"
            >
              <span className="material-symbols-outlined text-base">login</span>
              Entrar na Minha Conta
            </Link>
          </div>
        </div>

        <div className={`grid grid-cols-1 md:grid-cols-2 ${compact ? '' : 'xl:grid-cols-4'} gap-5`}>
          {CLASSIFICATION_GROUPS.map((group) => (
            <article
              key={group.id}
              className={`rounded-2xl border p-5 shadow-sm flex flex-col justify-between transition-all hover:shadow-md ${group.corCard}`}
            >
              <div>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${group.corBadge}`}
                >
                  {group.badge}
                </span>

                <h3 className="text-lg font-extrabold text-slate-900 mt-3 leading-snug">
                  {group.titulo}
                </h3>
                <p className="text-xs font-semibold text-slate-600 mt-0.5">{group.subtitulo}</p>
                <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">{group.descricao}</p>

                <ul className="mt-3 space-y-1.5 border-t border-slate-200/70 pt-3">
                  {group.destaques.map((item) => (
                    <li key={item} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                      <span className="material-symbols-outlined text-emerald-600 text-sm shrink-0 mt-0.5">
                        check_circle
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-200/80 space-y-2">
                <Link
                  href={group.primaryAction.href}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-container text-white text-xs font-bold px-3.5 py-2.5 shadow-sm transition-colors"
                >
                  <span className="material-symbols-outlined text-base">
                    {group.primaryAction.icon}
                  </span>
                  {group.primaryAction.label}
                </Link>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {group.secondaryActions.map((act) => (
                    <Link
                      key={act.href + act.label}
                      href={act.href}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-semibold px-2.5 py-2 text-center transition-colors"
                    >
                      <span className="material-symbols-outlined text-sm text-primary shrink-0">
                        {act.icon}
                      </span>
                      <span className="truncate">{act.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

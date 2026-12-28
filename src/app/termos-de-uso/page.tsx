import React from 'react';
import Link from 'next/link';
import { LegalAcceptanceReturn } from '@/components/LegalAcceptanceReturn';

export const metadata = {
  title: 'Termos de Uso & Regras do Pregão B2B | Varejista Online',
};

export default function TermosDeUsoPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2 border-b border-surface-container pb-5">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed text-xs font-bold">
          <span className="material-symbols-outlined text-[16px]">gavel</span>
          Contrato de Adesão B2B • Versão 2026.1
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Termos de Uso e Condições Gerais do Pregão
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant">
          Estes termos regulam o credenciamento, a participação em pregões eletrônicos, a mesa de negociações diretas, a liquidação financeira e a logística entre compradores e fornecedores na plataforma Varejista Online.
        </p>
      </div>

      <div className="bg-surface-container-lowest p-6 sm:p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-6 text-xs sm:text-sm text-on-surface leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">1. Objeto e Natureza da Plataforma</h2>
          <p className="text-on-surface-variant">
            O Varejista Online atua como ambiente digital de intermediação comercial B2B voltado à liquidez de estoques de alimentos, bebidas, cerealista, hortifruti e higiene/limpeza por meio de pregões eletrônicos, ofertas diretas e giro rápido (FEFO). A plataforma não é fabricante nem proprietária das mercadorias ofertadas pelos fornecedores cadastrados.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">2. Cadastro, KYC e Homologação</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-on-surface-variant">
            <li>O usuário declara que os dados cadastrais (CNPJ, CPF, Razão Social, endereço e alvarás sanitários) são verídicos e atualizados.</li>
            <li>Contas recém-cadastradas no Ambiente Original iniciam em análise documental (KYC) e dependem de homologação administrativa para liberação de limite operacional em pregões reais.</li>
            <li>É vedada a participação do fornecedor anunciante como comprador ou licitante em seus próprios lotes.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">3. Regras do Pregão, Anti-Sniping e Arremate</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-on-surface-variant">
            <li>Todos os lances registrados são vinculativos, irrevogáveis e gravados na trilha de auditoria WORM com hash SHA-256, data/hora e IP de origem.</li>
            <li>Lances enviados nos minutos finais configurados no parâmetro Anti-Sniping prorrogam automaticamente o encerramento do lote para garantir igualdade competitiva.</li>
            <li>O não cumprimento do pagamento após homologação do arremate poderá resultar em suspensão da conta e revisão do limite de crédito operacional.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">4. Preços, Comissões e Pagamentos</h2>
          <p className="text-on-surface-variant">
            As alíquotas de intermediação e eventuais tarifas operacionais vigentes constam no Painel de Comissões e são calculadas de forma transparente antes da confirmação de pedido. A confirmação de pagamentos no Ambiente Original depende exclusivamente de validação pelo provedor bancário integrado via webhook autenticado.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">5. Retirada FOB, Conferência de Carga e Disputas</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-on-surface-variant">
            <li>Nas operações FOB, o comprador deve agendar janela de doca, informar placa e motorista e realizar a conferência física/sanitária (lacre, validade FEFO e GTIN/EAN) no ato da retirada.</li>
            <li>Em caso de divergência documental, avaria ou desconformidade sanitária, o comprador deve registrar disputa no pedido antes do aceite definitivo.</li>
            <li>O fornecedor é integralmente responsável pela emissão regular de NF-e/DANFE e pela conformidade sanitária (ANVISA/MAPA) do lote ofertado.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">6. Ambiente Modelo (Demonstrativo)</h2>
          <p className="text-on-surface-variant">
            O Ambiente Modelo é destinado exclusivamente à experimentação didática. Lances, pedidos, cobranças PIX e notificações gerados no Ambiente Modelo não produzem efeitos financeiros, fiscais ou logísticos reais.
          </p>
        </section>

        <div className="pt-4 border-t border-surface-container flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap gap-4">
            <Link href="/politica-de-privacidade" className="font-bold text-primary hover:underline">
              Política de Privacidade →
            </Link>
            <Link href="/lgpd" className="font-bold text-primary hover:underline">
              Canal LGPD / Titular →
            </Link>
          </div>
          <Link href="/cadastro" className="px-4 py-2 bg-primary text-white font-bold rounded-xl">
            Ir para Cadastro Oficial
          </Link>
        </div>

        <LegalAcceptanceReturn documentType="termos" documentTitle="Termos de Uso" />
      </div>
    </div>
  );
}

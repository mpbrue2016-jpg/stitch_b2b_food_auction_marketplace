import React from 'react';
import Link from 'next/link';
import { LegalAcceptanceReturn } from '@/components/LegalAcceptanceReturn';

export const metadata = {
  title: 'Política de Privacidade & Cookies | Varejista Online',
};

export default function PoliticaDePrivacidadePage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2 border-b border-surface-container pb-5">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed text-xs font-bold">
          <span className="material-symbols-outlined text-[16px]">shield_person</span>
          LGPD (Lei nº 13.709/2018) • Versão 2026.1
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Política de Privacidade e Tratamento de Dados
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant">
          Saiba como coletamos, utilizamos, armazenamos e protegemos seus dados pessoais e corporativos no Varejista Online.
        </p>
      </div>

      <div className="bg-surface-container-lowest p-6 sm:p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-6 text-xs sm:text-sm text-on-surface leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">1. Dados Coletados</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-on-surface-variant">
            <li><strong>Identificação e Contato:</strong> Nome completo/Razão Social, Nome Fantasia, CPF, CNPJ, e-mail, telefone e endereço logístico (cidade, UF, CEP, logradouro).</li>
            <li><strong>Compliance e Documentação KYC:</strong> Cartão CNPJ, Contrato Social, Alvará Sanitário e laudos anexados ao Storage privado (`kyc-docs`).</li>
            <li><strong>Registros Transacionais e Segurança:</strong> Histórico de lances, propostas, pedidos, dados fiscais (NF-e/DANFE), agendamentos de doca (placa/motorista) e registros de auditoria WORM (IP de origem e hash SHA-256).</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">2. Finalidades e Bases Legais</h2>
          <p className="text-on-surface-variant">
            O tratamento de dados fundamenta-se na execução de contrato (art. 7º, V da LGPD), cumprimento de obrigação legal ou regulatória fiscal/sanitária (art. 7º, II), proteção ao crédito e prevenção à fraude em transações B2B (art. 7º, IX e X), bem como exercício regular de direitos em processos judiciais ou administrativos.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">3. Compartilhamento Estrito</h2>
          <p className="text-on-surface-variant">
            Os dados necessários para faturamento, emissão de NF-e e retirada logística em doca são compartilhados exclusivamente entre o comprador e o fornecedor envolvidos no respectivo pedido, bem como com provedores de infraestrutura (Supabase, provedores de pagamento homologados e consultas públicas à Receita Federal para validação cadastral). Não comercializamos dados pessoais.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">4. Cookies e Armazenamento Local</h2>
          <p className="text-on-surface-variant">
            Utilizamos cookies estritamente necessários para autenticação de sessão e armazenamento local (`localStorage`/`sessionStorage`) para manter preferências de ambiente (Modelo/Original), carrinho e estado de checkout.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-extrabold text-on-surface">5. Retenção e Segurança</h2>
          <p className="text-on-surface-variant">
            Documentos fiscais e registros de auditoria WORM são mantidos pelo prazo mínimo exigido pela legislação tributária e comercial brasileira. O acesso a documentos KYC é restrito ao titular da conta e ao compliance administrativo por meio de URLs assinadas temporárias.
          </p>
        </section>

        <div className="pt-4 border-t border-surface-container flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap gap-4">
            <Link href="/lgpd" className="font-bold text-primary hover:underline">
              Exercer Direitos LGPD (Art. 18) →
            </Link>
            <Link href="/termos-de-uso" className="font-bold text-primary hover:underline">
              Termos de Uso →
            </Link>
          </div>
          <Link href="/suporte" className="px-4 py-2 bg-surface-container hover:bg-surface-container-high font-bold rounded-xl">
            Falar com Suporte
          </Link>
        </div>

        <LegalAcceptanceReturn
          documentType="privacidade"
          documentTitle="Política de Privacidade (LGPD)"
        />
      </div>
    </div>
  );
}

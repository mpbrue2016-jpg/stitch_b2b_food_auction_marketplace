'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  hasSubstantialDraftData,
  markLegalDocumentValidated,
  readCadastroDraft,
  type CadastroDraftState,
} from '@/lib/cadastro-draft';

interface LegalAcceptanceReturnProps {
  documentType: 'termos' | 'privacidade';
  documentTitle: string;
}

export function LegalAcceptanceReturn({
  documentType,
  documentTitle,
}: LegalAcceptanceReturnProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<CadastroDraftState | null>(null);
  const [fromCadastro, setFromCadastro] = useState(false);

  useEffect(() => {
    setDraft(readCadastroDraft());
    if (typeof window !== 'undefined') {
      const retorno = new URLSearchParams(window.location.search).get('retorno');
      setFromCadastro(retorno === '/cadastro');
    }
  }, []);

  const alreadyValidated =
    documentType === 'termos'
      ? Boolean(draft?.termosValidado)
      : Boolean(draft?.privacidadeValidada);
  const otherValidated =
    documentType === 'termos'
      ? Boolean(draft?.privacidadeValidada)
      : Boolean(draft?.termosValidado);
  const hasDraft = hasSubstantialDraftData(draft);

  const handleValidateAndReturn = () => {
    const updated = markLegalDocumentValidated(documentType);
    setDraft(updated);
    router.push(`/cadastro?docValidado=${documentType}`);
  };

  const otherDocHref =
    documentType === 'termos'
      ? '/politica-de-privacidade?retorno=/cadastro'
      : '/termos-de-uso?retorno=/cadastro';
  const otherDocLabel =
    documentType === 'termos'
      ? 'Política de Privacidade (LGPD)'
      : 'Termos de Uso';

  return (
    <div className="mt-6 p-5 rounded-2xl border-2 border-primary/30 bg-primary-fixed/15 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-primary uppercase">
            <span className="material-symbols-outlined text-[18px]">
              {alreadyValidated ? 'verified' : 'fact_check'}
            </span>
            <span>
              {alreadyValidated
                ? `${documentTitle} validado para o seu cadastro`
                : `Verificação obrigatória para cadastro: ${documentTitle}`}
            </span>
          </div>
          <p className="text-xs text-on-surface-variant">
            {hasDraft || fromCadastro
              ? 'Seus dados já digitados no cadastro permanecem salvos. Ao validar este documento, você retorna automaticamente para continuar seu cadastro sem perder nenhum campo preenchido.'
              : 'Clique abaixo para validar sua leitura e concordância e seguir diretamente para o formulário de cadastro.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px] shrink-0">
          <span
            className={`px-2.5 py-1 rounded-full font-bold ${
              alreadyValidated
                ? 'bg-emerald-100 text-emerald-900'
                : 'bg-amber-100 text-amber-900'
            }`}
          >
            {documentTitle}: {alreadyValidated ? 'Validado' : 'Aguardando validação'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-full font-bold ${
              otherValidated
                ? 'bg-emerald-100 text-emerald-900'
                : 'bg-surface-container text-on-surface-variant'
            }`}
          >
            {otherDocLabel}: {otherValidated ? 'Validado' : 'Pendente'}
          </span>
        </div>
      </div>

      {hasDraft && draft && (
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-[11px] text-on-surface grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <span className="text-on-surface-variant block">Cadastro em andamento:</span>
            <strong className="text-on-surface">
              {draft.nomeFantasia || draft.razaoSocial || draft.perfilComercial.toUpperCase()}
            </strong>
          </div>
          <div>
            <span className="text-on-surface-variant block">Documento / E-mail:</span>
            <strong className="font-mono text-on-surface">
              {draft.cnpj || draft.cpf || draft.email || 'Em preenchimento'}
            </strong>
          </div>
          <div>
            <span className="text-on-surface-variant block">Cidade / UF:</span>
            <strong className="text-on-surface">
              {draft.cidade} / {draft.uf}
            </strong>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={otherDocHref}
          className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
        >
          <span>Verificar também: {otherDocLabel}</span>
          <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
        </Link>

        <button
          type="button"
          onClick={handleValidateAndReturn}
          className="px-5 py-2.5 bg-primary hover:bg-primary-container text-white text-xs font-extrabold rounded-xl shadow-sm transition-colors flex items-center gap-2"
        >
          <span className="material-symbols-outlined text-[18px]">check_circle</span>
          <span>
            {hasDraft || fromCadastro
              ? `Validar ${documentTitle} e Voltar ao Meu Cadastro`
              : `Validar ${documentTitle} e Ir para o Cadastro`}
          </span>
        </button>
      </div>
    </div>
  );
}

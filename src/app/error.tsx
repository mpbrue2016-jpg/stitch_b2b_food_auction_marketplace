'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Erro não tratado na aplicação:', error);
  }, [error]);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center space-y-6">
      <div className="bg-surface-container-lowest p-8 sm:p-10 rounded-2xl border border-error/30 shadow-sm space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-error-container text-on-error-container flex items-center justify-center mx-auto">
          <span className="material-symbols-outlined text-4xl">warning</span>
        </div>
        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-error-container text-on-error-container text-[11px] font-bold uppercase tracking-wider">
            Erro 500 • Instabilidade Temporária
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
            Ocorreu um erro inesperado ao processar esta tela
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant max-w-md mx-auto leading-relaxed">
            Nenhuma operação financeira foi executada. Tente recarregar a página ou retorne ao início.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="px-5 py-2.5 bg-primary hover:bg-primary-container text-white text-xs font-bold rounded-xl shadow-sm transition-colors inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">refresh</span>
            <span>Tentar Novamente</span>
          </button>
          <Link
            href="/"
            className="px-5 py-2.5 bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">home</span>
            <span>Ir para o Início</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

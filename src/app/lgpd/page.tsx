'use client';

import React, { useState } from 'react';
import Link from 'next/link';

export default function LgpdPage() {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [documento, setDocumento] = useState('');
  const [tipoSolicitacao, setTipoSolicitacao] = useState('confirmacao_acesso');
  const [detalhes, setDetalhes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [protocolo, setProtocolo] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setProtocolo(null);

    try {
      const res = await fetch('/api/lgpd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          email,
          documento,
          tipoSolicitacao,
          detalhes,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Não foi possível registrar sua solicitação LGPD.');
        return;
      }
      setProtocolo(data?.protocolo || 'LGPD-REGISTRADO');
      setDetalhes('');
    } catch {
      setErrorMsg('Erro de comunicação ao enviar solicitação LGPD.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2 border-b border-surface-container pb-5">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed text-xs font-bold">
          <span className="material-symbols-outlined text-[16px]">policy</span>
          Canal do Titular de Dados • Art. 18 da LGPD
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Central de Privacidade e Direitos LGPD
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant">
          Solicite confirmação de tratamento, acesso, correção cadastral, portabilidade ou eliminação/anonimização de dados pessoais diretamente ao Encarregado pelo Tratamento de Dados (DPO).
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1.5">
          <span className="material-symbols-outlined text-primary text-[22px]">badge</span>
          <h2 className="font-extrabold text-sm text-on-surface">Encarregado (DPO)</h2>
          <p className="text-on-surface-variant">
            Comitê de Compliance &amp; Privacidade B2B — Atendimento aos titulares de dados pessoais.
          </p>
        </div>
        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1.5">
          <span className="material-symbols-outlined text-secondary text-[22px]">schedule</span>
          <h2 className="font-extrabold text-sm text-on-surface">Prazo Legal</h2>
          <p className="text-on-surface-variant">
            Respostas em até 15 dias corridos para requisições completas de acesso/confirmação (Art. 19 da LGPD).
          </p>
        </div>
        <div className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-1.5">
          <span className="material-symbols-outlined text-primary text-[22px]">fingerprint</span>
          <h2 className="font-extrabold text-sm text-on-surface">Trilha Auditável</h2>
          <p className="text-on-surface-variant">
            Cada protocolo é registrado com carimbo temporal e hash criptográfico para rastreabilidade.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-surface-container-lowest p-6 sm:p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs"
      >
        <h2 className="text-base font-extrabold text-on-surface border-b border-surface-container pb-2">
          Registrar Requisição do Titular
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold text-on-surface uppercase mb-1">Nome Completo *:</label>
            <input
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              placeholder="Nome do titular ou representante legal"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold text-on-surface uppercase mb-1">E-mail de Retorno *:</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="contato@empresa.com.br"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold text-on-surface uppercase mb-1">CPF ou CNPJ (opcional):</label>
            <input
              type="text"
              value={documento}
              onChange={(e) => setDocumento(e.target.value)}
              placeholder="000.000.000-00 ou 00.000.000/0001-00"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 font-mono"
            />
          </div>
          <div>
            <label className="block font-bold text-on-surface uppercase mb-1">Direito Exercido *:</label>
            <select
              value={tipoSolicitacao}
              onChange={(e) => setTipoSolicitacao(e.target.value)}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            >
              <option value="confirmacao_acesso">Confirmação e Acesso aos Dados</option>
              <option value="correcao_dados">Correção de Dados Incompletos/Inexatos</option>
              <option value="portabilidade">Portabilidade dos Dados</option>
              <option value="eliminacao_anonimizacao">Eliminação ou Anonimização</option>
              <option value="revogacao_consentimento">Revogação de Consentimento</option>
              <option value="duvida_dpo">Contato / Dúvida ao DPO</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block font-bold text-on-surface uppercase mb-1">Detalhamento da Solicitação *:</label>
          <textarea
            rows={4}
            value={detalhes}
            onChange={(e) => setDetalhes(e.target.value)}
            required
            placeholder="Descreva claramente os dados ou registros objeto da sua solicitação..."
            className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-container text-on-error-container font-bold">
            {errorMsg}
          </div>
        )}

        {protocolo && (
          <div className="p-4 rounded-xl bg-secondary-container/25 border border-secondary/30 text-secondary font-semibold">
            Solicitação registrada com sucesso! Protocolo: <strong className="font-mono">{protocolo}</strong>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Link href="/politica-de-privacidade" className="font-bold text-primary hover:underline">
            ← Ler Política de Privacidade
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 bg-primary hover:bg-primary-container text-white font-bold rounded-xl shadow-sm transition-colors disabled:opacity-50"
          >
            {submitting ? 'Registrando...' : 'Enviar Solicitação LGPD'}
          </button>
        </div>
      </form>
    </div>
  );
}

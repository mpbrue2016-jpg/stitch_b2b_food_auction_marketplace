'use client';

import React, { useState } from 'react';
import Link from 'next/link';

const FAQ_ITEMS = [
  {
    q: 'Como funciona a aprovação KYC para participar dos pregões reais?',
    a: 'Ao concluir seu cadastro oficial, a conta inicia em análise documental. Envie Cartão CNPJ, Contrato Social e Alvará Sanitário pelo seu painel ou em /perfil para que o Compliance Master aprove o cadastro e libere o limite operacional.',
  },
  {
    q: 'O que é o mecanismo Anti-Sniping nos leilões?',
    a: 'Lances enviados dentro da janela final configurada pelo administrador prorrogam automaticamente o encerramento do lote para evitar arremates automatizados no último segundo.',
  },
  {
    q: 'Como funciona a retirada FOB e o agendamento de doca?',
    a: 'Após a confirmação do pagamento pelo provedor, acesse /pedidos, informe data, janela horária, placa do caminhão e motorista para emitir o Passe de Entrada com código verificável.',
  },
  {
    q: 'Como abrir divergência caso a carga apresente avaria ou validade divergente?',
    a: 'Antes de confirmar a entrega em /pedidos, utilize a ação de disputa no pedido correspondente informando o motivo detalhado para registro imediato na trilha WORM.',
  },
];

export default function SuportePage() {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [categoria, setCategoria] = useState('duvida_operacional');
  const [pedidoCodigo, setPedidoCodigo] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [protocolo, setProtocolo] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setProtocolo(null);

    try {
      const res = await fetch('/api/suporte', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          email,
          categoria,
          pedidoCodigo,
          mensagem,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Não foi possível registrar o chamado.');
        return;
      }
      setProtocolo(data?.protocolo || 'SUP-ABERTO');
      setMensagem('');
    } catch {
      setErrorMsg('Falha de comunicação ao enviar chamado.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-2 border-b border-surface-container pb-5">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed text-xs font-bold">
          <span className="material-symbols-outlined text-[16px]">support_agent</span>
          Central de Atendimento &amp; FAQ Operacional B2B
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Suporte ao Varejista e à Indústria
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant">
          Consulte dúvidas frequentes sobre credenciamento, leilões, docas FOB e pagamentos ou abra um protocolo de atendimento.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {FAQ_ITEMS.map((item) => (
          <div
            key={item.q}
            className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-2"
          >
            <h2 className="text-sm font-extrabold text-on-surface">{item.q}</h2>
            <p className="text-xs text-on-surface-variant leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-surface-container-lowest p-6 sm:p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs"
      >
        <h2 className="text-base font-extrabold text-on-surface border-b border-surface-container pb-2">
          Abrir Protocolo de Atendimento
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold uppercase mb-1">Nome / Razão Social *:</label>
            <input
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              placeholder="Empresa ou responsável"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">E-mail de Contato *:</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="suporte@suaempresa.com.br"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Assunto:</label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            >
              <option value="duvida_operacional">Dúvida Operacional / Pregão</option>
              <option value="kyc_homologacao">Homologação KYC / Limite de Crédito</option>
              <option value="doca_logistica">Agendamento de Doca FOB / Logística</option>
              <option value="financeiro_ted">Pagamento PIX / Solicitação TED</option>
              <option value="divergencia_disputa">Divergência de Carga / Disputa</option>
            </select>
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Código do Pedido ou Lote (opcional):</label>
            <input
              type="text"
              value={pedidoCodigo}
              onChange={(e) => setPedidoCodigo(e.target.value)}
              placeholder="Ex: PED-2026-123456"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block font-bold uppercase mb-1">Descrição do Atendimento *:</label>
          <textarea
            rows={4}
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
            required
            placeholder="Descreva sua dúvida ou ocorrência..."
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
            Chamado registrado com sucesso! Protocolo: <strong className="font-mono">{protocolo}</strong>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex gap-4">
            <Link href="/governanca" className="font-bold text-primary hover:underline">
              Regras de Governança →
            </Link>
            <Link href="/lgpd" className="font-bold text-primary hover:underline">
              Canal LGPD →
            </Link>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 bg-primary hover:bg-primary-container text-white font-bold rounded-xl shadow-sm disabled:opacity-50"
          >
            {submitting ? 'Enviando...' : 'Abrir Chamado de Suporte'}
          </button>
        </div>
      </form>
    </div>
  );
}

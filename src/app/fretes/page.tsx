'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useEnvironment } from '@/components/EnvironmentProvider';
import type { AuctionLot } from '@/lib/types';
import type { FreightQuoteOption } from '@/lib/freight-calculator';

const UF_OPTIONS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR',
  'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
];

export default function FretesPage() {
  const { envMode } = useEnvironment();
  const [lots, setLots] = useState<AuctionLot[]>([]);
  const [selectedLotId, setSelectedLotId] = useState('');
  const [ufOrigem, setUfOrigem] = useState('SP');
  const [ufDestino, setUfDestino] = useState('MG');
  const [paletes, setPaletes] = useState(4);
  const [caixas, setCaixas] = useState(160);
  const [pesoKg, setPesoKg] = useState('');
  const [refrigerado, setRefrigerado] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<FreightQuoteOption[]>([]);
  const [pesoConsiderado, setPesoConsiderado] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/lotes?env=${envMode}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.lots)) setLots(data.lots.slice(0, 20));
      })
      .catch(() => {});
  }, [envMode]);

  const handleSelectLot = (id: string) => {
    setSelectedLotId(id);
    const match = lots.find((l) => l.id === id);
    if (!match) return;
    setPaletes(Math.max(1, match.produto.paletes || 1));
    setCaixas(Math.max(1, match.produto.totalCaixas || 1));
    const ufMatch = match.produto.origem.match(/\b([A-Z]{2})\b/);
    if (ufMatch && UF_OPTIONS.includes(ufMatch[1])) {
      setUfOrigem(ufMatch[1]);
    }
  };

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/fretes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ufOrigem,
          ufDestino,
          paletes,
          caixas,
          pesoKg: pesoKg.trim() ? Number(pesoKg) : undefined,
          refrigerado,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Não foi possível calcular a estimativa de frete.');
        return;
      }
      setQuotes(Array.isArray(data?.opcoes) ? data.opcoes : []);
      setPesoConsiderado(typeof data?.pesoConsideradoKg === 'number' ? data.pesoConsideradoKg : null);
    } catch {
      setErrorMsg('Falha de comunicação ao consultar calculadora de frete.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2 border-b border-surface-container pb-5">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed text-xs font-bold">
          <span className="material-symbols-outlined text-[16px]">local_shipping</span>
          Simulador Logístico Rodoviário B2B
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Cotação Estimada de Frete (FOB vs. CIF)
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant">
          Compare a retirada FOB na doca do Centro de Distribuição com estimativas referenciais de frete fracionado ou carga fechada por paletização PBR.
        </p>
      </div>

      <form
        onSubmit={handleCalculate}
        className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs"
      >
        {lots.length > 0 && (
          <div>
            <label className="block font-bold uppercase mb-1">
              Preencher com dados de um lote aberto (opcional):
            </label>
            <select
              value={selectedLotId}
              onChange={(e) => handleSelectLot(e.target.value)}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            >
              <option value="">Selecionar lote manualmente...</option>
              {lots.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  {lot.codigoLote} — {lot.produto.titulo} ({lot.produto.paletes} paletes / {lot.produto.totalCaixas} cxs)
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block font-bold uppercase mb-1">UF Origem (CD):</label>
            <select
              value={ufOrigem}
              onChange={(e) => setUfOrigem(e.target.value)}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            >
              {UF_OPTIONS.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold uppercase mb-1">UF Destino:</label>
            <select
              value={ufDestino}
              onChange={(e) => setUfDestino(e.target.value)}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            >
              {UF_OPTIONS.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold uppercase mb-1">Paletes PBR:</label>
            <input
              type="number"
              min={1}
              max={32}
              value={paletes}
              onChange={(e) => setPaletes(Number(e.target.value))}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>

          <div>
            <label className="block font-bold uppercase mb-1">Total de Caixas:</label>
            <input
              type="number"
              min={1}
              value={caixas}
              onChange={(e) => setCaixas(Number(e.target.value))}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>

          <div>
            <label className="block font-bold uppercase mb-1">Peso Total (kg):</label>
            <input
              type="number"
              min={1}
              value={pesoKg}
              onChange={(e) => setPesoKg(e.target.value)}
              placeholder="Automático"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={refrigerado}
              onChange={(e) => setRefrigerado(e.target.checked)}
              className="rounded border-outline-variant text-primary"
            />
            <span>Carga refrigerada / cadeia fria (+28%)</span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="px-6 py-3 bg-primary hover:bg-primary-container text-white font-bold rounded-xl shadow-sm disabled:opacity-50"
          >
            {loading ? 'Calculando...' : 'Calcular Estimativas de Frete'}
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-container text-on-error-container font-bold">
            {errorMsg}
          </div>
        )}
      </form>

      {quotes.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <h2 className="text-base font-extrabold text-on-surface">
              Opções Logísticas ({ufOrigem} → {ufDestino})
            </h2>
            {pesoConsiderado !== null && (
              <span className="text-on-surface-variant font-mono">
                Peso cubado/estimado: <strong>{pesoConsiderado.toLocaleString('pt-BR')} kg</strong>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {quotes.map((opt) => (
              <div
                key={opt.modalidade}
                className="bg-surface-container-lowest p-5 rounded-2xl border border-outline-variant/30 shadow-sm space-y-2.5 text-xs"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-surface-container text-[10px] font-bold uppercase text-primary">
                  {opt.modalidade.replace('_', ' ')}
                </span>
                <h3 className="text-sm font-extrabold text-on-surface">{opt.titulo}</h3>
                <strong className="text-2xl font-extrabold text-secondary block">
                  {opt.valorEstimado === 0
                    ? 'R$ 0,00'
                    : `R$ ${opt.valorEstimado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                </strong>
                <p className="font-semibold text-on-surface">Prazo: {opt.prazoDiasUteis}</p>
                <p className="text-on-surface-variant leading-relaxed">{opt.observacao}</p>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-on-surface-variant bg-amber-50 border border-amber-200 rounded-xl p-3">
            <strong>Aviso operacional:</strong> Valores referenciais para planejamento comercial. Para contratação de frete CIF dedicado ou coleta em CD, utilize o{' '}
            <Link href="/pedidos" className="text-primary font-bold underline">
              painel de Pedidos &amp; Docas
            </Link>{' '}
            ou abra solicitação em{' '}
            <Link href="/suporte" className="text-primary font-bold underline">
              Suporte
            </Link>.
          </p>
        </div>
      )}
    </div>
  );
}

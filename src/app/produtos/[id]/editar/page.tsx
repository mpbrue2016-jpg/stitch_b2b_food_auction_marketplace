'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import type { AuctionLot } from '@/lib/types';

export default function EditarLotePage() {
  const params = useParams();
  const router = useRouter();
  const lotId = String(params?.id || '');
  const { user, profile, loading: authLoading } = useAuth();
  const { isDemoMode } = useEnvironment();

  const [lot, setLot] = useState<AuctionLot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [marca, setMarca] = useState('');
  const [fabricante, setFabricante] = useState('');
  const [origem, setOrigem] = useState('');
  const [embalagem, setEmbalagem] = useState('');
  const [unidadesPorEmbalagem, setUnidadesPorEmbalagem] = useState(1);
  const [totalCaixas, setTotalCaixas] = useState(1);
  const [paletes, setPaletes] = useState(1);
  const [dataValidade, setDataValidade] = useState('');
  const [lanceInicial, setLanceInicial] = useState(100);
  const [incrementoMinimo, setIncrementoMinimo] = useState(100);
  const [precoArremateImediato, setPrecoArremateImediato] = useState('');
  const [tipoFrete, setTipoFrete] = useState<'FOB' | 'CIF'>('FOB');
  const [tipoVenda, setTipoVenda] = useState<string>('leilao');
  const [imagemUrl, setImagemUrl] = useState('');

  useEffect(() => {
    if (!lotId || authLoading) return;
    let active = true;
    setLoading(true);
    fetch(`/api/lotes?env=${isDemoMode ? 'modelo' : 'original'}&id=${encodeURIComponent(lotId)}`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok || !data?.lot) {
          setErrorMsg(data?.error || 'Lote não encontrado para edição.');
          return;
        }
        const loaded = data.lot as AuctionLot;
        setLot(loaded);
        setTitulo(loaded.produto.titulo);
        setDescricao(loaded.produto.descricao);
        setMarca(loaded.produto.marca);
        setFabricante(loaded.produto.fabricante);
        setOrigem(loaded.produto.origem);
        setEmbalagem(loaded.produto.embalagem);
        setUnidadesPorEmbalagem(loaded.produto.unidadesPorEmbalagem);
        setTotalCaixas(loaded.produto.totalCaixas);
        setPaletes(loaded.produto.paletes);
        setDataValidade(loaded.produto.dataValidade.slice(0, 10));
        setLanceInicial(loaded.lanceInicial);
        setIncrementoMinimo(loaded.incrementoMinimo);
        setPrecoArremateImediato(
          loaded.precoArremateImediato ? String(loaded.precoArremateImediato) : ''
        );
        setTipoFrete(loaded.tipoFrete);
        setTipoVenda(loaded.tipoVenda);
        setImagemUrl(loaded.produto.imagemUrl);
      })
      .catch(() => {
        if (active) setErrorMsg('Não foi possível carregar os dados do lote.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lotId, authLoading, isDemoMode]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append('bucket', 'lot-images');
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        setErrorMsg(data?.error || 'Erro ao enviar nova foto do lote.');
        return;
      }
      setImagemUrl(data.url);
    } catch {
      setErrorMsg('Falha de comunicação ao enviar imagem.');
    } finally {
      setUploadingImg(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lot || saving) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/lotes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          loteId: lot.id,
          action: 'update_lot',
          titulo,
          descricao,
          marca,
          fabricante,
          origem,
          embalagem,
          unidadesPorEmbalagem,
          totalCaixas,
          paletes,
          dataValidade,
          lanceInicial: lot.totalLances === 0 ? lanceInicial : undefined,
          incrementoMinimo,
          precoArremateImediato: precoArremateImediato.trim() ? Number(precoArremateImediato) : null,
          tipoFrete,
          tipoVenda,
          imagemUrl,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Não foi possível salvar as alterações do lote.');
        return;
      }
      if (data?.lot) setLot(data.lot);
      setSuccessMsg(data?.message || 'Lote atualizado com sucesso!');
    } catch {
      setErrorMsg('Erro de comunicação ao atualizar lote.');
    } finally {
      setSaving(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4">
          <span className="material-symbols-outlined text-primary text-4xl">lock</span>
          <h1 className="text-xl font-extrabold text-on-surface">Autenticação necessária</h1>
          <p className="text-xs text-on-surface-variant">
            Entre com a conta fornecedora titular do lote ou administrador para editar informações.
          </p>
          <Link
            href={`/login?redirect=${encodeURIComponent(`/produtos/${lotId}/editar`)}`}
            className="inline-flex px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl"
          >
            Entrar na Conta
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 text-center space-y-3">
        <div className="w-10 h-10 rounded-full border-4 border-primary/20 border-t-primary animate-spin mx-auto" />
        <p className="text-xs font-bold text-on-surface-variant">Carregando dados do lote...</p>
      </div>
    );
  }

  if (!lot) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 space-y-4">
          <h1 className="text-xl font-extrabold text-on-surface">
            {errorMsg || 'Lote não localizado'}
          </h1>
          <Link href="/painel/fornecedor" className="inline-flex px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl">
            Voltar ao Painel do Fornecedor
          </Link>
        </div>
      </div>
    );
  }

  const isAdmin = isAuthorizedAdminProfile(profile);
  const isOwner = Boolean(user && lot.produto.fornecedorId === user.id);
  const isHomologado = lot.status === 'homologado';

  if (!isOwner && !isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-error/30 space-y-4">
          <h1 className="text-xl font-extrabold text-on-surface">Acesso restrito ao anunciante</h1>
          <p className="text-xs text-on-surface-variant">
            Apenas o fornecedor proprietário deste lote ou o Administrador Master pode editá-lo.
          </p>
          <button
            type="button"
            onClick={() => router.push('/painel/fornecedor')}
            className="px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl"
          >
            Voltar ao Painel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container pb-4">
        <div>
          <span className="text-[11px] font-bold uppercase text-primary block">
            {lot.codigoLote} • GTIN {lot.produto.gtinEan}
          </span>
          <h1 className="text-2xl font-extrabold text-on-surface">Editar Lote de Estoque</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/leiloes/${lot.id}`}
            className="px-4 py-2 bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-bold rounded-xl"
          >
            Ver Pregão
          </Link>
          <Link
            href="/painel/fornecedor"
            className="px-4 py-2 bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-bold rounded-xl"
          >
            Voltar ao Painel
          </Link>
        </div>
      </div>

      {isHomologado && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
          Este lote já foi arrematado e homologado em Escrow, portanto suas informações não podem mais ser alteradas.
        </div>
      )}

      {lot.totalLances > 0 && !isHomologado && (
        <div className="p-4 rounded-xl bg-primary-fixed/30 border border-primary/20 text-on-surface text-xs font-semibold">
          Este pregão já possui {lot.totalLances} lance(s). Para preservar a lisura do leilão, o valor do lance inicial fica bloqueado para alteração.
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-5 text-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block font-bold uppercase mb-1">Título do Lote *:</label>
            <input
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Marca *:</label>
            <input
              type="text"
              value={marca}
              onChange={(e) => setMarca(e.target.value)}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Fabricante *:</label>
            <input
              type="text"
              value={fabricante}
              onChange={(e) => setFabricante(e.target.value)}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">CD / Origem *:</label>
            <input
              type="text"
              value={origem}
              onChange={(e) => setOrigem(e.target.value)}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Embalagem:</label>
            <input
              type="text"
              value={embalagem}
              onChange={(e) => setEmbalagem(e.target.value)}
              disabled={isHomologado}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Unidades por Caixa *:</label>
            <input
              type="number"
              min={1}
              value={unidadesPorEmbalagem}
              onChange={(e) => setUnidadesPorEmbalagem(Number(e.target.value))}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Total de Caixas *:</label>
            <input
              type="number"
              min={1}
              value={totalCaixas}
              onChange={(e) => setTotalCaixas(Number(e.target.value))}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Paletes PBR *:</label>
            <input
              type="number"
              min={1}
              value={paletes}
              onChange={(e) => setPaletes(Number(e.target.value))}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Data Limite de Validade *:</label>
            <input
              type="date"
              value={dataValidade}
              onChange={(e) => setDataValidade(e.target.value)}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Lance Inicial (R$) *:</label>
            <input
              type="number"
              min={100}
              step="0.01"
              value={lanceInicial}
              onChange={(e) => setLanceInicial(Number(e.target.value))}
              disabled={isHomologado || lot.totalLances > 0}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Incremento Mínimo (R$) *:</label>
            <input
              type="number"
              min={50}
              step="0.01"
              value={incrementoMinimo}
              onChange={(e) => setIncrementoMinimo(Number(e.target.value))}
              disabled={isHomologado}
              required
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Arremate Imediato (R$):</label>
            <input
              type="number"
              step="0.01"
              value={precoArremateImediato}
              onChange={(e) => setPrecoArremateImediato(e.target.value)}
              disabled={isHomologado}
              placeholder="Opcional"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold uppercase mb-1">Frete:</label>
              <select
                value={tipoFrete}
                onChange={(e) => setTipoFrete(e.target.value as 'FOB' | 'CIF')}
                disabled={isHomologado}
                className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
              >
                <option value="FOB">FOB (Retirada CD)</option>
                <option value="CIF">CIF (Entrega)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold uppercase mb-1">Modalidade:</label>
              <select
                value={tipoVenda}
                onChange={(e) => setTipoVenda(e.target.value)}
                disabled={isHomologado}
                className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
              >
                <option value="leilao">Leilão</option>
                <option value="giro_rapido">Giro Rápido</option>
                <option value="venda_direta">Venda Direta</option>
                <option value="operacao_especial">Operação Especial</option>
              </select>
            </div>
          </div>
        </div>

        <div>
          <label className="block font-bold uppercase mb-1">Descrição Técnica &amp; Comercial:</label>
          <textarea
            rows={3}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            disabled={isHomologado}
            className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
          />
        </div>

        <div className="space-y-2">
          <label className="block font-bold uppercase">Imagem do Lote:</label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={imagemUrl}
              onChange={(e) => setImagemUrl(e.target.value)}
              disabled={isHomologado}
              className="flex-1 min-w-[220px] bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 font-mono"
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={isHomologado || uploadingImg}
              onClick={() => fileRef.current?.click()}
              className="px-4 py-2 bg-surface-container hover:bg-surface-container-high font-bold rounded-xl disabled:opacity-50"
            >
              {uploadingImg ? 'Enviando...' : 'Enviar Nova Foto'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-container text-on-error-container font-bold">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-xl bg-secondary-container/25 border border-secondary/30 text-secondary font-bold">
            {successMsg}
          </div>
        )}

        {!isHomologado && (
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-3 bg-primary hover:bg-primary-container text-white font-bold rounded-xl shadow-sm transition-colors disabled:opacity-50"
            >
              {saving ? 'Salvando alterações...' : 'Salvar Alterações do Lote'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

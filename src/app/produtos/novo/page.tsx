'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Barcode,
  CheckCircle2,
  Factory,
  ImagePlus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Store,
  Upload,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { DemoBadge, DidacticHint } from '@/components/DemoBadge';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import {
  formatGtinOriginLabel,
  normalizeGtinString,
  sanitizeCest,
  sanitizeNcm,
  validateBarcodeInput,
} from '@/lib/gtin';
import { estimateB2BFreight } from '@/lib/freight-calculator';
import type {
  BarcodeLookupAttempt,
  GtinCatalogProduct,
  GtinDataOrigin,
  ProductCategory,
} from '@/lib/types';

type LotPresetType = 'industria' | 'pequeno_mercado' | 'cerealista' | 'hortifruti' | 'higiene_limpeza';
type LogisticsExpeditionMode = 'balcao_local' | 'doca_cd_wms' | 'entrega_propria';
type CargoTemperatureMode = 'seco' | 'climatizado' | 'refrigerado';

interface FormErrorDetail {
  campo: string;
  motivo: string;
}

const BR_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

function futureDateIso(daysAhead: number): string {
  return new Date(Date.now() + daysAhead * 86400000).toISOString().split('T')[0];
}

const LOT_IMAGE_PRESETS = [
  { label: 'Mercado & Estoque Parado', url: '/images/banners/banner-pequenos-mercados.jpg' },
  { label: 'Cerealista & Grãos (Sacaria)', url: '/images/lotes/lote-cerealista-feijao.jpg' },
  { label: 'Hortifruti CEASA (Caixas)', url: '/images/lotes/lote-hortifruti-caixas.jpg' },
  { label: 'Higiene e Limpeza (Combo)', url: '/images/lotes/lote-higiene-limpeza.jpg' },
  { label: 'Arroz & Grãos (Fardos)', url: '/images/lotes/lote-arroz-5kg.webp' },
  { label: 'Cafés & Mercearia Seca', url: '/images/lotes/lote-418-cafe.webp' },
  { label: 'Óleos & Condimentos', url: '/images/lotes/lote-8492-oleo.webp' },
  { label: 'Detergentes & Conservação', url: '/images/lotes/lote-detergente-500ml.webp' },
];

async function resizeFileTo4x3WebpBlob(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new window.Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Falha ao ler imagem'));
      img.src = objectUrl;
    });

    const targetWidth = 800;
    const targetHeight = 600;
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível');

    const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const targetRatio = targetWidth / targetHeight;
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;

    if (imgRatio > targetRatio) {
      sw = img.naturalHeight * targetRatio;
      sx = (img.naturalWidth - sw) / 2;
    } else {
      sh = img.naturalWidth / targetRatio;
      sy = (img.naturalHeight - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), 'image/webp', 0.85)
    );
    if (!blob) throw new Error('Falha ao codificar imagem WebP');
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function NovoProdutoContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const modeloParam = searchParams.get('modelo');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { user, profile, loading: authLoading } = useAuth();
  const { isDemoMode, setEnvMode, simulateCreateProduct } = useEnvironment();

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [presetMode, setPresetMode] = useState<LotPresetType>(
    modeloParam === 'pequeno_mercado' ? 'pequeno_mercado' : 'industria'
  );
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [simulatedModeCreated, setSimulatedModeCreated] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitErrors, setSubmitErrors] = useState<FormErrorDetail[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [aiDescError, setAiDescError] = useState<string | null>(null);
  const [createdLotCode, setCreatedLotCode] = useState<string | null>(null);

  // Form states
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [generatingDesc, setGeneratingDesc] = useState(false);
  const [marca, setMarca] = useState('');
  const [fabricante, setFabricante] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [gtinEan, setGtinEan] = useState('');
  const [dun14, setDun14] = useState('');
  const [origem, setOrigem] = useState('CD Jundiaí - SP');
  const [ufOrigem, setUfOrigem] = useState('SP');
  const [raioKm, setRaioKm] = useState(modeloParam === 'pequeno_mercado' ? 25 : 150);
  const [modalidadeLogistica, setModalidadeLogistica] = useState<LogisticsExpeditionMode>(
    modeloParam === 'pequeno_mercado' ? 'balcao_local' : 'doca_cd_wms'
  );
  const [conservacaoCarga, setConservacaoCarga] = useState<CargoTemperatureMode>('seco');
  const [unidadesPorEmbalagem, setUnidadesPorEmbalagem] = useState(20);
  const [totalCaixas, setTotalCaixas] = useState(100);
  const [paletes, setPaletes] = useState(4);
  const [dataValidade, setDataValidade] = useState(() => futureDateIso(180));
  const [lanceInicial, setLanceInicial] = useState(25000);
  const [incrementoMinimo, setIncrementoMinimo] = useState(500);
  const [precoArremate, setPrecoArremate] = useState(32000);
  const [tipoVenda, setTipoVenda] = useState<'leilao' | 'venda_direta' | 'giro_rapido'>('leilao');
  const [tipoFrete, setTipoFrete] = useState<'FOB' | 'CIF'>('FOB');
  const [laudoAnvisa, setLaudoAnvisa] = useState(true);
  const [imagemUrl, setImagemUrl] = useState('/images/lotes/lote-arroz-5kg.webp');
  const [embalagemDesc, setEmbalagemDesc] = useState('');
  const [pesoProduto, setPesoProduto] = useState('');
  const [ncmCodigo, setNcmCodigo] = useState('');
  const [cestCodigo, setCestCodigo] = useState('');

  // Consulta de Código de Barras GTIN (OSCBR -> SI5 Global -> Kodebar)
  const [barcodeLookupInput, setBarcodeLookupInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupNotice, setLookupNotice] = useState<string | null>(null);
  const [lookupOrigin, setLookupOrigin] = useState<GtinDataOrigin | undefined>(undefined);
  const [lookupOriginalOrigin, setLookupOriginalOrigin] = useState<string | undefined>(undefined);
  const [lookupAttempts, setLookupAttempts] = useState<BarcodeLookupAttempt[]>([]);
  const [lookupProductMeta, setLookupProductMeta] = useState<GtinCatalogProduct | null>(null);
  const [savingCatalogManual, setSavingCatalogManual] = useState(false);

  const resolveCategoryBySlug = useCallback(
    (slug: string, list: ProductCategory[] = categories) =>
      list.find((c) => c.slug === slug)?.id || list[0]?.id || slug,
    [categories]
  );

  useEffect(() => {
    fetch(`/api/categorias?env=${isDemoMode ? 'modelo' : 'original'}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.categories) && data.categories.length > 0) {
          const cats: ProductCategory[] = data.categories;
          setCategories(cats);
          setCategoriaId((prev) => {
            if (cats.some((c) => c.id === prev)) return prev;
            const bySlug = cats.find((c) => c.slug === prev);
            return bySlug ? bySlug.id : cats[0].id;
          });
        }
      })
      .catch(() => {});
  }, [isDemoMode]);

  const applyPreset = useCallback(
    (mode: LotPresetType) => {
      setPresetMode(mode);
      setSubmitError(null);
      setSubmitErrors([]);
      setLookupError(null);
      setLookupNotice(null);
      setLookupProductMeta(null);
      if (mode === 'pequeno_mercado') {
        setTitulo('Sobra de Estoque · Café Torrado e Moído 500g (25 Caixas Fechadas)');
        setMarca('Pilão / Três Corações');
        setFabricante('Minimercado Central Bairro (Liquidação)');
        setCategoriaId(resolveCategoryBySlug('alimentos-secos'));
        setGtinEan('7896089011357');
        setDun14('17896089011354');
        setOrigem('Depósito Local · Zona Leste - SP');
        setUfOrigem('SP');
        setRaioKm(25);
        setModalidadeLogistica('balcao_local');
        setConservacaoCarga('seco');
        setUnidadesPorEmbalagem(12);
        setTotalCaixas(25);
        setPaletes(1);
        setDataValidade(futureDateIso(60));
        setLanceInicial(1800);
        setIncrementoMinimo(100);
        setPrecoArremate(2400);
        setTipoVenda('giro_rapido');
        setTipoFrete('FOB');
        setLaudoAnvisa(true);
        setImagemUrl('/images/banners/banner-pequenos-mercados.jpg');
        setDescricao(
          'Lote excedente de loja física em caixas lacradas de fábrica, armazenadas em depósito seco e ventilado. Ideal para mercados de bairro e mercearias com retirada rápida no local e nota fiscal garantida.'
        );
      } else if (mode === 'cerealista') {
        setTitulo('Feijão Carioca Tipo 1 Extra · 200 Fardos (6.000 kg)');
        setMarca('Cerealista Sul / Kicaldo');
        setFabricante('Beneficiadora Cerealista Sul Ltda');
        setCategoriaId(resolveCategoryBySlug('cerealista'));
        setGtinEan('7896292001014');
        setDun14('17896292001011');
        setOrigem('Armazém Cerealista Campinas - SP');
        setUfOrigem('SP');
        setRaioKm(300);
        setModalidadeLogistica('doca_cd_wms');
        setConservacaoCarga('seco');
        setUnidadesPorEmbalagem(30);
        setTotalCaixas(200);
        setPaletes(5);
        setDataValidade(futureDateIso(180));
        setLanceInicial(22000);
        setIncrementoMinimo(400);
        setPrecoArremate(29500);
        setTipoVenda('leilao');
        setTipoFrete('FOB');
        setLaudoAnvisa(true);
        setImagemUrl('/images/lotes/lote-cerealista-feijao.jpg');
        setDescricao(
          'Lote cerealista safra nova em fardos de 30x1kg sobre paletes PBR. Umidade controlada e classificação Tipo 1 oficial para atacado e redes supermercadistas.'
        );
      } else if (mode === 'hortifruti') {
        setTitulo('Hortifruti CEAGESP Mix · Tomate, Cebola & Batata (120 Caixas 20kg)');
        setMarca('AgroVale Hortifruti');
        setFabricante('Cooperativa Agrícola Vale Verde');
        setCategoriaId(resolveCategoryBySlug('hortifruti'));
        setGtinEan('7898990021048');
        setDun14('17898990021045');
        setOrigem('CEAGESP Vila Leopoldina - SP (Box 14)');
        setUfOrigem('SP');
        setRaioKm(45);
        setModalidadeLogistica('doca_cd_wms');
        setConservacaoCarga('refrigerado');
        setUnidadesPorEmbalagem(20);
        setTotalCaixas(120);
        setPaletes(2);
        setDataValidade(futureDateIso(25));
        setLanceInicial(5800);
        setIncrementoMinimo(200);
        setPrecoArremate(7900);
        setTipoVenda('giro_rapido');
        setTipoFrete('FOB');
        setLaudoAnvisa(true);
        setImagemUrl('/images/lotes/lote-hortifruti-caixas.jpg');
        setDescricao(
          'Caixas plásticas higienizadas de 20kg com colheita selecionada do dia. Retirada imediata em doca refrigerada para sacolões, hortifrutis e supermercados.'
        );
      } else if (mode === 'higiene_limpeza') {
        setTitulo('Combo Higiene e Limpeza · Sabão em Pó, Desinfetante & Papel (200 Fardos)');
        setMarca('LimpMais / Ypê');
        setFabricante('Distribuidora LimpMais Brasil Ltda');
        setCategoriaId(resolveCategoryBySlug('higiene-limpeza'));
        setGtinEan('7891150054127');
        setDun14('17891150054124');
        setOrigem('CD Osasco - SP (Galpão Higiene)');
        setUfOrigem('SP');
        setRaioKm(300);
        setModalidadeLogistica('doca_cd_wms');
        setConservacaoCarga('seco');
        setUnidadesPorEmbalagem(12);
        setTotalCaixas(200);
        setPaletes(4);
        setDataValidade(futureDateIso(365));
        setLanceInicial(16400);
        setIncrementoMinimo(300);
        setPrecoArremate(21900);
        setTipoVenda('leilao');
        setTipoFrete('FOB');
        setLaudoAnvisa(true);
        setImagemUrl('/images/lotes/lote-higiene-limpeza.jpg');
        setDescricao(
          'Carga fechada de produtos de higiene e limpeza com embalagens originais termoencolhidas. Alta margem de revenda para varejo alimentar e perfumarias.'
        );
      } else {
        setTitulo('');
        setMarca('');
        setFabricante('');
        setCategoriaId(categories[0]?.id || 'alimentos-secos');
        setGtinEan('');
        setDun14('');
        setOrigem('CD Jundiaí - SP');
        setUfOrigem('SP');
        setRaioKm(150);
        setModalidadeLogistica('doca_cd_wms');
        setConservacaoCarga('seco');
        setUnidadesPorEmbalagem(20);
        setTotalCaixas(100);
        setPaletes(4);
        setDataValidade(futureDateIso(180));
        setLanceInicial(25000);
        setIncrementoMinimo(500);
        setPrecoArremate(32000);
        setTipoVenda('leilao');
        setTipoFrete('FOB');
        setLaudoAnvisa(true);
        setImagemUrl('/images/lotes/lote-arroz-5kg.webp');
        setDescricao('');
        setEmbalagemDesc('');
        setPesoProduto('');
        setNcmCodigo('');
        setCestCodigo('');
        setLookupOrigin(undefined);
        setLookupAttempts([]);
      }
    },
    [categories, resolveCategoryBySlug]
  );

  const appliedModeloRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      modeloParam === 'pequeno_mercado' ||
      modeloParam === 'cerealista' ||
      modeloParam === 'hortifruti' ||
      modeloParam === 'higiene_limpeza'
    ) {
      if (appliedModeloRef.current !== modeloParam) {
        appliedModeloRef.current = modeloParam;
        applyPreset(modeloParam);
      }
    } else {
      appliedModeloRef.current = null;
    }
  }, [modeloParam, applyPreset]);

  useEffect(() => {
    if (profile) {
      if (!fabricante) {
        setFabricante(profile.razaoSocial || profile.nomeFantasia || '');
      }
      if (profile.endereco?.uf && BR_UFS.includes(profile.endereco.uf.toUpperCase())) {
        setUfOrigem(profile.endereco.uf.toUpperCase());
      }
    }
  }, [profile, fabricante]);

  const totalUnidades = Math.max(0, unidadesPorEmbalagem) * Math.max(0, totalCaixas);
  const precoUnitarioEstimado = totalUnidades > 0 ? (lanceInicial / totalUnidades).toFixed(2) : '0.00';
  const diasValidadeCalc = dataValidade
    ? Math.ceil((new Date(dataValidade).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : 0;
  const freightPreview = estimateB2BFreight({
    ufOrigem,
    ufDestino: ufOrigem,
    paletes,
    caixas: totalCaixas,
    refrigerado: conservacaoCarga === 'refrigerado',
  });

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError(null);
    setUploadingImage(true);
    try {
      const webpBlob = await resizeFileTo4x3WebpBlob(file);
      const formData = new FormData();
      formData.append('bucket', 'lot-images');
      formData.append(
        'file',
        new File([webpBlob], `lote-${Date.now()}.webp`, { type: 'image/webp' })
      );

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        setImageError(data?.error || 'Não foi possível enviar a foto para o Storage.');
        return;
      }
      setImagemUrl(data.url);
    } catch {
      setImageError('Não foi possível processar a imagem. Use PNG, JPG ou WEBP.');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const matchCategoryByText = useCallback(
    (categoryText: string) => {
      if (!categoryText.trim() || categories.length === 0) return;
      const clean = categoryText
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const matched = categories.find((cat) => {
        const catClean = cat.nome
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return (
          catClean.includes(clean) ||
          clean.includes(catClean.split('&')[0].trim()) ||
          cat.slug.replace('-', ' ').includes(clean)
        );
      });
      if (matched) setCategoriaId(matched.id);
    },
    [categories]
  );

  const handleGtinLookup = async (customCode?: string, forceRefresh = false) => {
    const raw = customCode ?? (barcodeLookupInput || gtinEan);
    const validation = validateBarcodeInput(raw);
    if (!validation.valid) {
      setLookupError(validation.error || 'Código de barras inválido.');
      setLookupNotice(null);
      setLookupAttempts([]);
      return;
    }

    const preservedCode = validation.gtin;
    setBarcodeLookupInput(preservedCode);
    setLookupLoading(true);
    setLookupError(null);
    setLookupNotice(null);

    try {
      const envQuery = isDemoMode ? 'modelo' : 'original';
      const url = `/api/gtin?code=${encodeURIComponent(preservedCode)}&env=${envQuery}${
        forceRefresh ? '&refresh=true' : ''
      }`;
      const res = await fetch(url, { cache: 'no-store' });
      const data = await res.json().catch(() => null);

      if (Array.isArray(data?.attempts)) {
        setLookupAttempts(data.attempts);
      }

      if (!res.ok || !data?.found || !data?.product) {
        setLookupProductMeta(null);
        setLookupOrigin('manual');
        setLookupOriginalOrigin(undefined);
        if (validation.format === 'GTIN-14') {
          setDun14(preservedCode);
        }
        setGtinEan(preservedCode);
        setLookupError(
          data?.error ||
            'Produto não encontrado nas bases externas. Preencha os dados manualmente abaixo.'
        );
        return;
      }

      const prod = data.product as GtinCatalogProduct;
      setLookupProductMeta(prod);
      setLookupOrigin(prod.origemDados);
      setLookupOriginalOrigin(data.originalOrigin ? String(data.originalOrigin) : undefined);

      // Preservar zeros à esquerda em todos os campos de código de barras
      setGtinEan(prod.gtin);
      if (prod.gtinTipo === 'GTIN-14') {
        setDun14(prod.gtin);
      }
      if (prod.nome) setTitulo(prod.nome);
      if (prod.marca) setMarca(prod.marca);
      if (prod.descricao) setDescricao(prod.descricao);
      if (prod.categoria) matchCategoryByText(prod.categoria);
      if (prod.imagemUrl) setImagemUrl(prod.imagemUrl);
      if (prod.peso) setPesoProduto(prod.peso);
      if (prod.embalagem) setEmbalagemDesc(prod.embalagem);
      if (prod.ncm) setNcmCodigo(prod.ncm);
      if (prod.cest) setCestCodigo(prod.cest);

      setLookupNotice(
        `Produto "${prod.nome}" (${prod.gtinTipo}: ${prod.gtin}) preenchido automaticamente via ${formatGtinOriginLabel(
          prod.origemDados
        )}. Você pode editar qualquer campo manualmente.`
      );
    } catch {
      setLookupError('Falha de comunicação ao consultar APIs de código de barras.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSaveManualCatalog = async () => {
    const validation = validateBarcodeInput(gtinEan || barcodeLookupInput);
    if (!validation.valid) {
      setLookupError(validation.error || 'Informe um GTIN válido para salvar no catálogo.');
      return;
    }
    if (!titulo.trim() || titulo.trim().length < 3) {
      setLookupError('Informe o título/nome do produto (mínimo 3 caracteres) antes de salvar.');
      return;
    }

    if (isDemoMode) {
      setLookupOrigin('modelo_demo');
      setLookupNotice(
        `SIMULAÇÃO — AMBIENTE MODELO: Edição manual do GTIN ${validation.gtin} validada localmente.`
      );
      return;
    }

    setSavingCatalogManual(true);
    setLookupError(null);
    try {
      const catNome = categories.find((c) => c.id === categoriaId)?.nome || '';
      const res = await fetch('/api/gtin', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gtin: validation.gtin,
          nome: titulo.trim(),
          marca: marca.trim(),
          descricao: descricao.trim(),
          categoria: catNome,
          imagemUrl: imagemUrl.trim(),
          peso: pesoProduto.trim(),
          embalagem: embalagemDesc.trim() || `Caixa c/ ${unidadesPorEmbalagem} un`,
          ncm: sanitizeNcm(ncmCodigo),
          cest: sanitizeCest(cestCodigo),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.product) {
        setLookupProductMeta(data.product);
        setLookupOrigin(data.product.origemDados || 'manual');
        setLookupNotice(
          data.message || `GTIN ${validation.gtin} atualizado manualmente no Supabase.`
        );
      } else {
        setLookupError(data?.error || 'Não foi possível salvar os dados manuais do GTIN.');
      }
    } catch {
      setLookupError('Falha de comunicação ao salvar catálogo GTIN.');
    } finally {
      setSavingCatalogManual(false);
    }
  };

  const handleGenerateDescription = async () => {
    if (!titulo.trim()) return;
    setGeneratingDesc(true);
    setAiDescError(null);
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'description',
          productName: titulo,
          brand: marca || 'Linha Comercial',
          packaging: `${totalCaixas} caixas (${paletes} paletes), validade ${dataValidade}, frete ${tipoFrete} em ${origem}`,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.reply) {
        setAiDescError(
          data?.error || 'Serviço de IA indisponível no momento. Redija a descrição manualmente.'
        );
        return;
      }
      setDescricao(data.reply);
    } catch {
      setAiDescError('Falha de comunicação com o serviço de IA.');
    } finally {
      setGeneratingDesc(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitErrors([]);

    const issues: FormErrorDetail[] = [];

    if (titulo.trim().length < 3) {
      issues.push({
        campo: 'Título Comercial do Lote',
        motivo: 'Informe o nome completo e volume do lote (mínimo 3 caracteres).',
      });
    }
    if (marca.trim().length < 2) {
      issues.push({
        campo: 'Marca / Linha',
        motivo: 'Informe a marca do produto ou linha comercial (mínimo 2 caracteres).',
      });
    }
    if (fabricante.trim().length < 2) {
      issues.push({
        campo: presetMode === 'pequeno_mercado' ? 'Mercado / Razão Social Vendedora' : 'Indústria / Fabricante',
        motivo: 'Informe o nome da empresa/mercado responsável pela oferta.',
      });
    }
    if (origem.trim().length < 3) {
      issues.push({
        campo: 'Local de Retirada / Origem',
        motivo: 'Informe a loja, depósito local ou centro de distribuição (CD) de retirada.',
      });
    }

    const gtinCheck = validateBarcodeInput(gtinEan);
    if (!gtinCheck.valid) {
      issues.push({
        campo: 'GTIN / EAN',
        motivo:
          gtinCheck.error ||
          'Código de barras GS1 inválido (aceitos EAN-8, GTIN-12, EAN-13 ou GTIN-14 com dígito verificador válido).',
      });
    }

    const cleanDun14 = normalizeGtinString(dun14);
    if (cleanDun14) {
      const dunCheck = validateBarcodeInput(cleanDun14);
      if (!dunCheck.valid || cleanDun14.length !== 14) {
        issues.push({
          campo: 'DUN-14 (Caixa Coletiva)',
          motivo:
            dunCheck.error ||
            'Quando preenchido, o DUN-14 deve possuir 14 dígitos e dígito verificador GS1 válido.',
        });
      }
    }

    if (!Number.isFinite(unidadesPorEmbalagem) || unidadesPorEmbalagem < 1) {
      issues.push({
        campo: 'Unidades por Caixa',
        motivo: 'Informe pelo menos 1 unidade por caixa/fardo.',
      });
    }
    if (!Number.isFinite(totalCaixas) || totalCaixas < 1) {
      issues.push({
        campo: 'Total de Caixas / Fardos',
        motivo: 'Informe pelo menos 1 caixa ou fardo disponível.',
      });
    }
    if (!Number.isFinite(paletes) || paletes < 1) {
      issues.push({
        campo: 'Paletes / Volumes',
        motivo: 'Informe pelo menos 1 palete PBR ou volume para expedição.',
      });
    }

    if (!dataValidade || Number.isNaN(new Date(dataValidade).getTime())) {
      issues.push({
        campo: 'Data Limite de Validade',
        motivo: 'Informe uma data de validade válida para cálculo FEFO.',
      });
    } else if (!isDemoMode && diasValidadeCalc < 15) {
      issues.push({
        campo: 'Shelf Life (Validade FEFO)',
        motivo: `A validade mínima exigida para lotes reais é de 15 dias a partir de hoje (faltam ${Math.max(
          0,
          diasValidadeCalc
        )} dia(s)).`,
      });
    }

    if (!laudoAnvisa) {
      issues.push({
        campo: 'Declaração Sanitária (ANVISA / MAPA)',
        motivo:
          'Confirme que as embalagens estão íntegras e dentro da validade para liberar a publicação.',
      });
    }

    if (!Number.isFinite(raioKm) || raioKm < 5 || raioKm > 5000) {
      issues.push({
        campo: 'Raio Logístico (km)',
        motivo: 'Informe um raio de cobertura logística entre 5 km e 5.000 km.',
      });
    }

    if (lanceInicial < 100) {
      issues.push({
        campo: 'Lance Inicial (R$)',
        motivo: 'O lance inicial deve ser de no mínimo R$ 100,00.',
      });
    }
    if (incrementoMinimo < 50) {
      issues.push({
        campo: 'Incremento Mínimo (R$)',
        motivo: 'O incremento mínimo deve ser de no mínimo R$ 50,00.',
      });
    }
    if (precoArremate > 0 && precoArremate <= lanceInicial) {
      issues.push({
        campo: 'Arremate Imediato (R$)',
        motivo:
          'O preço de arremate imediato deve ser superior ao lance inicial (ou deixe 0 para desativar).',
      });
    }

    if (issues.length > 0) {
      setSubmitErrors(issues);
      setSubmitError(
        `Foram encontradas ${issues.length} pendência(s) na validação do lote. Confira os motivos abaixo:`
      );
      return;
    }

    const normalizedOrigin = origem.trim().toUpperCase().endsWith(`- ${ufOrigem}`)
      ? origem.trim()
      : `${origem.trim()} (${ufOrigem})`;

    if (isDemoMode) {
      setSubmitting(true);
      const simLot = simulateCreateProduct({
        titulo,
        lanceInicial,
        incrementoMinimo,
        precoArremateImediato: precoArremate > 0 ? precoArremate : undefined,
        tipoVenda,
        tipoFrete,
        raioKm,
        produto: {
          id: '',
          sku: '',
          titulo,
          descricao,
          marca,
          fabricante: fabricante || 'Empresa Demonstração (Modelo)',
          origem: normalizedOrigin,
          categoriaId: categoriaId || 'alimentos-secos',
          gtinEan: gtinEan || '7890000000001',
          dun14: dun14 || '17890000000008',
          imagemUrl,
          embalagem: embalagemDesc.trim() || `Caixa c/ ${unidadesPorEmbalagem} un`,
          unidadesPorEmbalagem,
          totalCaixas,
          totalUnidades: unidadesPorEmbalagem * totalCaixas,
          paletes,
          dataValidade,
          diasRestantesValidade: Math.max(0, diasValidadeCalc),
          statusShelfLife: 'atencao',
          laudoSanitarioAnvisa: laudoAnvisa,
          statusFiscal: 'homologado',
          precoReferenciaMercado: Number(precoUnitarioEstimado) * 1.65,
          peso: pesoProduto.trim() || undefined,
          ncm: sanitizeNcm(ncmCodigo) || undefined,
          cest: sanitizeCest(cestCodigo) || undefined,
          origemDadosGtin: lookupOrigin || 'manual',
          isDemo: true,
        },
      });
      setCreatedLotCode(simLot.codigoLote);
      setSimulatedModeCreated(true);
      setSubmitting(false);
      setSuccess(true);
      setTimeout(() => {
        router.push('/leiloes');
      }, 1800);
      return;
    }

    if (!user) {
      const msg =
        'Faça login com uma conta fornecedora, anunciante ou administrativa para publicar lotes reais.';
      setSubmitError(msg);
      setSubmitErrors([{ campo: 'Autenticação', motivo: msg }]);
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch('/api/lotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titulo,
          descricao,
          marca,
          fabricante,
          categoriaId,
          gtinEan: normalizeGtinString(gtinEan),
          dun14: cleanDun14,
          origem: normalizedOrigin,
          unidadesPorEmbalagem,
          totalCaixas,
          paletes,
          dataValidade,
          lanceInicial,
          incrementoMinimo,
          precoArremateImediato: precoArremate > 0 ? precoArremate : undefined,
          tipoVenda,
          tipoFrete,
          raioKm,
          laudoSanitarioAnvisa: laudoAnvisa,
          imagemUrl,
          embalagem: embalagemDesc.trim() || undefined,
          peso: pesoProduto.trim() || undefined,
          ncm: sanitizeNcm(ncmCodigo) || undefined,
          cest: sanitizeCest(cestCodigo) || undefined,
          origemDadosGtin: lookupOrigin || 'manual',
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        const apiMotivos = Array.isArray(data?.motivos)
          ? (data.motivos as FormErrorDetail[])
          : [{ campo: 'Publicação no Supabase', motivo: data?.error || 'Erro ao publicar lote.' }];
        setSubmitError(data?.error || 'Erro ao publicar lote no marketplace.');
        setSubmitErrors(apiMotivos);
        setSubmitting(false);
        return;
      }

      setCreatedLotCode(data?.lot?.codigoLote || null);
      setSimulatedModeCreated(false);
      setSubmitting(false);
      setSuccess(true);
      setTimeout(() => {
        router.push('/leiloes?env=original');
      }, 1500);
    } catch {
      setSubmitError('Falha de comunicação ao cadastrar o lote. Tente novamente.');
      setSubmitting(false);
    }
  };

  const canPublishReal = Boolean(
    user && (profile?.role === 'fornecedor' || isAuthorizedAdminProfile(profile))
  );

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Breadcrumb */}
      <nav className="text-xs text-on-surface-variant flex items-center gap-1.5">
        <Link href="/" className="hover:text-primary">Início</Link>
        <span>/</span>
        <Link href="/painel/fornecedor" className="hover:text-primary">Painel do Vendedor</Link>
        <span>/</span>
        <span className="font-bold text-primary">Cadastro de Produtos &amp; Liquidação de Estoque</span>
      </nav>

      {/* Title */}
      <div className="space-y-1">
        {isDemoMode && (
          <div className="mb-1 flex items-center gap-2 flex-wrap">
            <DemoBadge compact />
            <span className="text-[11px] font-bold text-amber-800">
              Simulação de publicação no Ambiente Modelo
            </span>
          </div>
        )}
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Publicar Lote ou Liquidar Estoque Parado
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant">
          Para indústrias, distribuidores e pequenos mercados: cadastre lotes fechados ou pontas de estoque com validação GS1 e custódia Escrow.
        </p>
      </div>

      {isDemoMode && (
        <DidacticHint
          title="Aqui você cadastra seus produtos"
          text="Escolha um dos modelos rápidos abaixo ou preencha os campos para testar como um anúncio aparece nos pregões. A publicação será salva apenas na sua simulação demonstrativa."
        />
      )}

      {isDemoMode && canPublishReal && (
        <div className="p-4 rounded-2xl bg-secondary-container/25 border border-secondary/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <span className="font-bold text-on-surface">
            Você já possui conta fornecedora real! Deseja publicar um produto verdadeiro no Ambiente Original?
          </span>
          <button
            type="button"
            onClick={() => setEnvMode('original')}
            className="px-4 py-2 bg-secondary text-white font-bold rounded-xl shrink-0"
          >
            Mudar para Ambiente Original (Real)
          </button>
        </div>
      )}

      {!isDemoMode && !authLoading && !canPublishReal && (
        <div className="p-4 rounded-2xl bg-primary-fixed/40 border border-primary/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <span className="font-bold text-on-surface">
            {!user
              ? 'Entre com uma conta Fornecedor, Vendedor ou Admin para publicar lotes reais no Supabase.'
              : 'Seu perfil atual é Comprador. Apenas contas Fornecedor, Vendedor/Anunciante ou Admin publicam lotes reais.'}
          </span>
          {!user && (
            <Link
              href="/cadastro"
              className="px-4 py-2 bg-primary text-white font-bold rounded-xl shrink-0 text-center"
            >
              Cadastrar Fornecedor / Anunciante
            </Link>
          )}
        </div>
      )}

      {/* Quick Preset Switcher */}
      {!success && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => applyPreset('pequeno_mercado')}
              className={`text-left p-4 rounded-2xl border transition-all flex items-start gap-3 ${
                presetMode === 'pequeno_mercado'
                  ? 'bg-secondary-container/20 border-secondary shadow-sm ring-1 ring-secondary/30'
                  : 'bg-surface-container-lowest border-outline-variant/30 hover:border-secondary/50'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-secondary text-white flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <span className="text-xs font-extrabold text-on-surface block">
                  Modelo: Pequeno Mercado (Estoque Parado)
                </span>
                <span className="text-[11px] text-on-surface-variant block leading-snug">
                  Ideal para fardos encalhados ou sobras de compra (a partir de R$ 100 e 1 palete / poucas caixas).
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => applyPreset('industria')}
              className={`text-left p-4 rounded-2xl border transition-all flex items-start gap-3 ${
                presetMode === 'industria'
                  ? 'bg-primary-fixed/40 border-primary shadow-sm ring-1 ring-primary/30'
                  : 'bg-surface-container-lowest border-outline-variant/30 hover:border-primary/50'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
                <Factory className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <span className="text-xs font-extrabold text-on-surface block">
                  Modelo: Indústria / Atacado (Paletizado)
                </span>
                <span className="text-[11px] text-on-surface-variant block leading-snug">
                  Parametrização para cargas fechadas, múltiplos paletes PBR e pregão aberto no CD.
                </span>
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-bold text-on-surface-variant uppercase">Modelos por segmento:</span>
            <button
              type="button"
              onClick={() => applyPreset('cerealista')}
              className={`px-3 py-1.5 rounded-lg border font-bold transition-colors ${
                presetMode === 'cerealista'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container-lowest border-outline-variant/30 text-on-surface hover:border-primary'
              }`}
            >
              Cerealista &amp; Grãos
            </button>
            <button
              type="button"
              onClick={() => applyPreset('hortifruti')}
              className={`px-3 py-1.5 rounded-lg border font-bold transition-colors ${
                presetMode === 'hortifruti'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container-lowest border-outline-variant/30 text-on-surface hover:border-primary'
              }`}
            >
              Hortifruti &amp; CEASA
            </button>
            <button
              type="button"
              onClick={() => applyPreset('higiene_limpeza')}
              className={`px-3 py-1.5 rounded-lg border font-bold transition-colors ${
                presetMode === 'higiene_limpeza'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container-lowest border-outline-variant/30 text-on-surface hover:border-primary'
              }`}
            >
              Higiene e Limpeza
            </button>
          </div>
        </div>
      )}

      {success ? (
        <div className="p-8 bg-secondary-container/20 rounded-2xl border border-secondary/30 text-center space-y-3">
          {simulatedModeCreated && (
            <div className="flex justify-center">
              <DemoBadge />
            </div>
          )}
          <CheckCircle2 className="w-12 h-12 text-secondary mx-auto" />
          <h3 className="font-bold text-xl text-secondary">
            {simulatedModeCreated
              ? `SIMULAÇÃO — AMBIENTE MODELO: ${createdLotCode || 'Lote'} publicado na demonstração!`
              : createdLotCode
              ? `${createdLotCode} Cadastrado e Pregão Ativado!`
              : 'Lote Cadastrado e Pregão Ativado!'}
          </h3>
          <p className="text-xs text-on-surface-variant">
            {simulatedModeCreated
              ? 'Seu lote modelo entrou no catálogo demonstrativo local (com tarja MODELO) para você visualizar como funciona. Para anúncios comerciais reais, conclua seu cadastro oficial.'
              : 'O lote foi homologado no Supabase sem tarja demonstrativa e já está visível no Ambiente Original para compradores reais. Redirecionando...'}
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="bg-surface-container-lowest p-6 sm:p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-6 text-xs">
          {/* Seção 1: Dados do Produto & Consulta Inteligente GTIN */}
          <div className="space-y-4">
            <h3 className="text-sm font-extrabold text-primary uppercase tracking-wider flex items-center gap-1.5 border-b border-surface-container pb-2">
              <span className="material-symbols-outlined text-[18px]">inventory</span>
              1. Identificação do Produto, Código de Barras (GS1) &amp; Foto
            </h3>

            {/* Painel de Consulta Automática GTIN (OSCBR -> SI5 Global -> Kodebar) */}
            <div className="p-4 rounded-xl bg-primary-fixed/30 border border-primary/30 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Barcode className="w-5 h-5 text-primary" />
                  <div>
                    <span className="font-extrabold text-xs text-on-surface uppercase block">
                      Preenchimento Automático por Código de Barras (EAN-8, GTIN-12, EAN-13, GTIN-14)
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      Consulta em cascata no backend (OSCBR → SI5 Global → Kodebar) com cache local 24h + Supabase e zeros à esquerda preservados.
                    </span>
                  </div>
                </div>
                {lookupOrigin && (
                  <span className="px-2.5 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed font-extrabold text-[10px] uppercase shrink-0 self-start sm:self-auto">
                    Origem: {formatGtinOriginLabel(lookupOrigin)}
                    {lookupOriginalOrigin &&
                    lookupOriginalOrigin !== 'cache_supabase' &&
                    lookupOriginalOrigin !== 'cache_memoria_24h'
                      ? ` (${formatGtinOriginLabel(lookupOriginalOrigin)})`
                      : ''}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={barcodeLookupInput}
                    onChange={(e) => {
                      const clean = normalizeGtinString(e.target.value);
                      setBarcodeLookupInput(clean);
                      setGtinEan(clean);
                      if (clean.length === 14) setDun14(clean);
                    }}
                    placeholder="Digite ou bipe o código (ex: 07891000325858 ou 7896089011357)"
                    className="w-full bg-white px-3 py-2.5 pr-24 rounded-xl border border-outline-variant/40 font-mono text-xs font-bold text-on-surface"
                  />
                  {barcodeLookupInput.length > 0 && (
                    <span className="absolute right-2.5 top-2 px-2 py-0.5 rounded bg-surface-container text-[10px] font-bold text-primary">
                      {validateBarcodeInput(barcodeLookupInput).format ||
                        `${barcodeLookupInput.length} dígitos`}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={lookupLoading || !barcodeLookupInput}
                  onClick={() => void handleGtinLookup()}
                  className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-white font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{lookupLoading ? 'Consultando APIs...' : 'Consultar Código'}</span>
                </button>

                {!isDemoMode && lookupProductMeta && (
                  <button
                    type="button"
                    disabled={lookupLoading}
                    onClick={() => void handleGtinLookup(undefined, true)}
                    title="Forçar atualização nas APIs externas"
                    className="px-3 py-2.5 rounded-xl bg-white hover:bg-surface-container border border-outline-variant/40 text-primary font-bold text-xs flex items-center justify-center gap-1 shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${lookupLoading ? 'animate-spin' : ''}`} />
                    <span>Atualizar API</span>
                  </button>
                )}
              </div>

              {isDemoMode && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="font-bold text-on-surface-variant">Testar códigos Modelo:</span>
                  {[
                    { code: '00123457', label: 'EAN-8 (00123457)' },
                    { code: '012345678905', label: 'GTIN-12 (012345678905)' },
                    { code: '7896089011357', label: 'EAN-13 (7896089011357)' },
                    { code: '07891000325858', label: 'GTIN-14 (07891000325858)' },
                  ].map((sample) => (
                    <button
                      key={sample.code}
                      type="button"
                      onClick={() => {
                        setBarcodeLookupInput(sample.code);
                        void handleGtinLookup(sample.code);
                      }}
                      className="px-2 py-1 rounded bg-white hover:bg-surface-container border border-outline-variant/40 font-mono font-bold text-primary"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              )}

              {lookupNotice && (
                <div className="p-2.5 rounded-lg bg-secondary-container/30 border border-secondary/40 text-secondary font-bold text-[11px]">
                  {lookupNotice}
                </div>
              )}

              {lookupError && (
                <div className="p-2.5 rounded-lg bg-error-container/70 border border-error/40 text-on-error-container font-bold text-[11px]">
                  {lookupError}
                </div>
              )}

              {lookupAttempts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="font-bold text-on-surface-variant">Rastreio sequencial:</span>
                  {lookupAttempts.map((att, idx) => (
                    <span
                      key={`${att.provider}-${idx}`}
                      title={att.mensagem}
                      className={`px-2 py-0.5 rounded font-bold border ${
                        att.status === 'encontrado' || att.status === 'cache_hit'
                          ? 'bg-secondary-fixed text-on-secondary-fixed border-secondary/30'
                          : att.status === 'erro_autenticacao' || att.status === 'franquia_esgotada'
                          ? 'bg-error-container text-on-error-container border-error/30'
                          : 'bg-white text-on-surface-variant border-outline-variant/30'
                      }`}
                    >
                      {att.nomeExibicao}: {att.status} ({att.latenciaMs}ms)
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">Título Comercial do Lote:</label>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Sobra de Estoque · Café 500g (25 Caixas) ou Arroz 5kg (1.500 Fardos)"
                className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            {/* Foto do Lote */}
            <div className="p-4 bg-surface-container-low rounded-xl border border-outline-variant/20 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="font-bold text-on-surface uppercase flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-primary" />
                  <span>Foto Real ou Modelo do Lote:</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-surface-container border border-outline-variant/40 text-primary font-bold text-[11px] transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingImage ? 'Enviando ao Storage...' : 'Enviar Foto do Depósito'}</span>
                  </button>
                </div>
              </div>

              {imageError && (
                <p className="text-[11px] font-bold text-error">{imageError}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden border border-outline-variant/30 bg-surface-container">
                  <Image
                    src={imagemUrl}
                    alt={titulo || 'Prévia do lote'}
                    fill
                    sizes="(max-width: 640px) 100vw, 280px"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (imagemUrl !== '/images/lotes/lote-arroz-5kg.webp') {
                        setImagemUrl('/images/lotes/lote-arroz-5kg.webp');
                        setImageError('Imagem externa indisponível; aplicada imagem padrão do catálogo.');
                      }
                    }}
                    className="object-cover"
                  />
                </div>
                <div className="sm:col-span-2 space-y-2">
                  <span className="text-[11px] font-bold text-on-surface-variant block">
                    Ou selecione uma imagem rápida da categoria:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {LOT_IMAGE_PRESETS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => {
                          setImagemUrl(preset.url);
                          setImageError(null);
                        }}
                        className={`p-1.5 rounded-lg border text-left transition-all ${
                          imagemUrl === preset.url
                            ? 'border-primary bg-primary-fixed/40 ring-1 ring-primary'
                            : 'border-outline-variant/30 bg-white hover:border-primary/50'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full rounded overflow-hidden mb-1">
                          <Image
                            src={preset.url}
                            alt={preset.label}
                            fill
                            sizes="120px"
                            referrerPolicy="no-referrer"
                            className="object-cover"
                          />
                        </div>
                        <span className="text-[10px] font-bold text-on-surface line-clamp-1 block">
                          {preset.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-bold text-on-surface uppercase">Descrição Comercial / Técnica:</label>
                <button
                  type="button"
                  disabled={!titulo.trim() || generatingDesc}
                  onClick={handleGenerateDescription}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-fixed/60 hover:bg-primary-fixed text-primary font-bold text-[11px] transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{generatingDesc ? 'Redigindo com IA...' : 'Sugerir Descrição com IA'}</span>
                </button>
              </div>
              {aiDescError && (
                <p className="text-[11px] font-bold text-error mb-1">{aiDescError}</p>
              )}
              <textarea
                rows={3}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Condições de armazenagem, estado das caixas, embalagem e faturamento..."
                className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Marca / Linha:</label>
                <input
                  type="text"
                  value={marca}
                  onChange={(e) => setMarca(e.target.value)}
                  placeholder="Ex: Camil, Pilão, Liza..."
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">
                  {presetMode === 'pequeno_mercado' ? 'Mercado / Razão Social Vendedora:' : 'Indústria / Fabricante:'}
                </label>
                <input
                  type="text"
                  value={fabricante}
                  onChange={(e) => setFabricante(e.target.value)}
                  placeholder={presetMode === 'pequeno_mercado' ? 'Nome do Mercado ou CNPJ' : 'Razão Social ou Fábrica'}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Categoria B2B:</label>
                <select
                  value={categoriaId}
                  onChange={(e) => setCategoriaId(e.target.value)}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs cursor-pointer"
                  required
                >
                  {categories.length === 0 ? (
                    <option value="">Carregando categorias...</option>
                  ) : (
                    categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.nome}</option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* GS1 Barcodes & Classificação Fiscal */}
            <div className="space-y-3 p-4 bg-surface-container-low rounded-xl border border-outline-variant/20">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">
                    GTIN / EAN / UPC (Zeros Preservados):
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={gtinEan}
                    onChange={(e) => {
                      const clean = normalizeGtinString(e.target.value);
                      setGtinEan(clean);
                      setBarcodeLookupInput(clean);
                    }}
                    placeholder="0789000000000"
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 font-mono text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">
                    DUN-14 (Caixa Coletiva - Opcional):
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={dun14}
                    onChange={(e) => setDun14(normalizeGtinString(e.target.value))}
                    placeholder="01789000000007"
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">
                    Local de Retirada / Origem:
                  </label>
                  <input
                    type="text"
                    value={origem}
                    onChange={(e) => setOrigem(e.target.value)}
                    placeholder="Ex: Minimercado / CD Local - SP"
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-outline-variant/20">
                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">Peso / Conteúdo:</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={pesoProduto}
                    onChange={(e) => setPesoProduto(e.target.value)}
                    placeholder="Ex: 500 g ou 10,5 kg"
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs"
                  />
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">Embalagem Comercial:</label>
                  <input
                    type="text"
                    maxLength={160}
                    value={embalagemDesc}
                    onChange={(e) => setEmbalagemDesc(e.target.value)}
                    placeholder={`Ex: Caixa c/ ${unidadesPorEmbalagem} un`}
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs"
                  />
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">NCM (Fiscal 8 díg.):</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    value={ncmCodigo}
                    onChange={(e) => setNcmCodigo(sanitizeNcm(e.target.value))}
                    placeholder="Ex: 09012100"
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">CEST (7 díg. opcional):</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={7}
                    value={cestCodigo}
                    onChange={(e) => setCestCodigo(sanitizeCest(e.target.value))}
                    placeholder="Ex: 1709600"
                    className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-on-surface-variant">
                  Editou algum dado ou preencheu manualmente? Salve no catálogo Supabase sem duplicar o GTIN:
                </span>
                <button
                  type="button"
                  disabled={savingCatalogManual || !gtinEan || !titulo.trim()}
                  onClick={() => void handleSaveManualCatalog()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-surface-container border border-outline-variant/40 text-primary font-bold text-[11px] disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {savingCatalogManual
                      ? 'Salvando GTIN...'
                      : 'Salvar / Atualizar Ficha no Catálogo GTIN'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Seção 2: Embalagem & Volume */}
          <div className="space-y-4">
            <h3 className="text-sm font-extrabold text-primary uppercase tracking-wider flex items-center gap-1.5 border-b border-surface-container pb-2">
              <span className="material-symbols-outlined text-[18px]">package_2</span>
              2. Especificações de Embalagem e Volume
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Unidades por Caixa:</label>
                <input
                  type="number"
                  min="1"
                  value={unidadesPorEmbalagem}
                  onChange={(e) => setUnidadesPorEmbalagem(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Total de Caixas / Fardos:</label>
                <input
                  type="number"
                  min="1"
                  value={totalCaixas}
                  onChange={(e) => setTotalCaixas(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Paletes (ou Volumes):</label>
                <input
                  type="number"
                  min="1"
                  value={paletes}
                  onChange={(e) => setPaletes(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
              </div>

              <div className="bg-surface-container-low p-2 rounded-xl flex flex-col justify-center">
                <span className="text-[10px] text-on-surface-variant font-bold uppercase">Volume Total:</span>
                <span className="text-sm font-extrabold text-primary">
                  {totalUnidades.toLocaleString('pt-BR')} unidades
                </span>
              </div>
            </div>
          </div>

          {/* Seção 3: Shelf Life & Conformidade ANVISA */}
          <div className="space-y-4">
            <h3 className="text-sm font-extrabold text-primary uppercase tracking-wider flex items-center gap-1.5 border-b border-surface-container pb-2">
              <span className="material-symbols-outlined text-[18px]">verified</span>
              3. Shelf Life (Validade FEFO) e Compliance
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Data Limite de Validade:</label>
                <input
                  type="date"
                  value={dataValidade}
                  onChange={(e) => setDataValidade(e.target.value)}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
                {dataValidade && (
                  <p
                    className={`mt-1 text-[11px] font-bold ${
                      diasValidadeCalc < 15
                        ? 'text-error'
                        : diasValidadeCalc < 60
                        ? 'text-amber-700'
                        : 'text-secondary'
                    }`}
                  >
                    {diasValidadeCalc < 0
                      ? `Produto vencido há ${Math.abs(diasValidadeCalc)} dia(s) — publicação bloqueada.`
                      : diasValidadeCalc < 15
                      ? `${diasValidadeCalc} dia(s) restantes — mínimo obrigatório no Ambiente Original é 15 dias.`
                      : `${diasValidadeCalc} dias de validade restante (${
                          diasValidadeCalc < 60 ? 'Giro Rápido FEFO' : 'Prazo Regular'
                        }).`}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-4">
                <input
                  type="checkbox"
                  id="anvisa"
                  checked={laudoAnvisa}
                  onChange={(e) => setLaudoAnvisa(e.target.checked)}
                  className="w-4 h-4 text-primary rounded cursor-pointer"
                />
                <label htmlFor="anvisa" className="font-bold text-on-surface cursor-pointer">
                  Atesto embalagens íntegras, dentro da validade e conformidade sanitária ANVISA / MAPA.
                </label>
              </div>
            </div>
          </div>

          {/* Seção 3B: Logística Operacional (Pequenos Modelos vs Indústria) */}
          <div className="space-y-4">
            <h3 className="text-sm font-extrabold text-primary uppercase tracking-wider flex items-center gap-1.5 border-b border-surface-container pb-2">
              <span className="material-symbols-outlined text-[18px]">local_shipping</span>
              4. Logística Operacional (Pequeno Mercado vs Indústria)
            </h3>

            <div
              className={`p-3.5 rounded-xl border text-[11px] flex items-start gap-2.5 ${
                presetMode === 'pequeno_mercado'
                  ? 'bg-secondary-container/20 border-secondary/40 text-on-surface'
                  : 'bg-primary-fixed/25 border-primary/30 text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[20px] text-primary shrink-0 mt-0.5">
                {presetMode === 'pequeno_mercado' ? 'storefront' : 'warehouse'}
              </span>
              <div className="space-y-0.5">
                <strong className="block">
                  {presetMode === 'pequeno_mercado'
                    ? 'Fluxo Logístico Modelo Pequeno (Estoque Parado de Loja / Mercado)'
                    : 'Fluxo Logístico Modelo Indústria / Atacado (Carga Paletizada em CD)'}
                </strong>
                <span className="text-on-surface-variant block">
                  {presetMode === 'pequeno_mercado'
                    ? 'Permite retirada rápida no balcão/depósito por veículo utilitário, VUC ou carro, sem obrigatoriedade de doca com empilhadeira ou palete fechado. Recomendado raio local (15 a 45 km) e prazo de 24h a 48h.'
                    : 'Operação estruturada para paletes PBR em doca industrial com agendamento WMS (janela horária, placa e motorista em /pedidos) ou envio por transportadora CIF fracionada/lotação.'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">UF de Origem:</label>
                <select
                  value={ufOrigem}
                  onChange={(e) => setUfOrigem(e.target.value)}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs font-bold"
                >
                  {BR_UFS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">
                  Raio Logístico (km):
                </label>
                <select
                  value={raioKm}
                  onChange={(e) => setRaioKm(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs font-bold"
                >
                  <option value={15}>15 km • Bairro / Local</option>
                  <option value={25}>25 km • Zona Urbana (Pequeno Mercado)</option>
                  <option value={45}>45 km • Região Metropolitana</option>
                  <option value={150}>150 km • Regional / Interior</option>
                  <option value={300}>300 km • Estadual Amplo</option>
                  <option value={1000}>1.000 km • Interestadual / Nacional</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">
                  Estrutura de Expedição:
                </label>
                <select
                  value={modalidadeLogistica}
                  onChange={(e) =>
                    setModalidadeLogistica(e.target.value as LogisticsExpeditionMode)
                  }
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                >
                  <option value="balcao_local">Balcão / Depósito Local (Utilitário/VUC)</option>
                  <option value="doca_cd_wms">Doca CD com Empilhadeira (WMS)</option>
                  <option value="entrega_propria">Frota Própria / Transportadora CIF</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">
                  Conservação da Carga:
                </label>
                <select
                  value={conservacaoCarga}
                  onChange={(e) => setConservacaoCarga(e.target.value as CargoTemperatureMode)}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                >
                  <option value="seco">Carga Seca (Ambiente)</option>
                  <option value="climatizado">Climatizada (15°C a 22°C)</option>
                  <option value="refrigerado">Refrigerada / Cadeia Fria</option>
                </select>
              </div>
            </div>

            {/* Prévia Referencial de Frete B2B */}
            <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/25 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-extrabold text-on-surface uppercase">
                  Simulação Logística Automática ({ufOrigem} • {paletes} vol./paletes • Peso est.{' '}
                  {freightPreview.pesoConsideradoKg.toLocaleString('pt-BR')} kg)
                </span>
                <Link href="/fretes" className="text-primary font-bold hover:underline">
                  Abrir Simulador Completo →
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                {freightPreview.opcoes.map((opt) => (
                  <div
                    key={opt.modalidade}
                    className="p-2.5 rounded-lg bg-white border border-outline-variant/25 space-y-0.5"
                  >
                    <strong className="text-on-surface block">{opt.titulo}</strong>
                    <span className="text-primary font-extrabold block">
                      {opt.valorEstimado === 0
                        ? 'R$ 0,00 (Retira FOB)'
                        : `Est. R$ ${opt.valorEstimado.toLocaleString('pt-BR', {
                            minimumFractionDigits: 2,
                          })}`}
                    </span>
                    <span className="text-on-surface-variant block">{opt.prazoDiasUteis}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Seção 5: Regras Comerciais & Pregão */}
          <div className="space-y-4">
            <h3 className="text-sm font-extrabold text-primary uppercase tracking-wider flex items-center gap-1.5 border-b border-surface-container pb-2">
              <span className="material-symbols-outlined text-[18px]">gavel</span>
              5. Parametrização Comercial do Pregão
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Modalidade de Venda:</label>
                <select
                  value={tipoVenda}
                  onChange={(e) => setTipoVenda(e.target.value as 'leilao' | 'venda_direta' | 'giro_rapido')}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs cursor-pointer"
                >
                  <option value="leilao">Leilão Aberto (Pregão)</option>
                  <option value="giro_rapido">Giro Rápido FEFO (Liquidação)</option>
                  <option value="venda_direta">Venda Direta / Preço Fixo</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Tipo de Frete:</label>
                <select
                  value={tipoFrete}
                  onChange={(e) => setTipoFrete(e.target.value as 'FOB' | 'CIF')}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs cursor-pointer"
                >
                  <option value="FOB">FOB (Comprador retira no local)</option>
                  <option value="CIF">CIF (Vendedor entrega no destino)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Lance Inicial (R$):</label>
                <input
                  type="number"
                  min="100"
                  step="10"
                  value={lanceInicial}
                  onChange={(e) => setLanceInicial(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs font-bold text-primary"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Incremento Mínimo (R$):</label>
                <input
                  type="number"
                  min="50"
                  step="10"
                  value={incrementoMinimo}
                  onChange={(e) => setIncrementoMinimo(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">Arremate Imediato (R$ · opcional):</label>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={precoArremate}
                  onChange={(e) => setPrecoArremate(Number(e.target.value))}
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs font-bold text-secondary"
                />
              </div>

              <div className="bg-surface-container-low p-2 rounded-xl flex flex-col justify-center">
                <span className="text-[10px] text-on-surface-variant font-bold uppercase">Custo Unitário Base:</span>
                <span className="text-sm font-extrabold text-secondary">
                  R$ {precoUnitarioEstimado} / unidade
                </span>
              </div>
            </div>
          </div>

          {(submitError || submitErrors.length > 0) && (
            <div
              role="alert"
              className="p-4 bg-error-container text-on-error-container rounded-xl text-xs space-y-2 border border-error/30"
            >
              <div className="font-extrabold flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px]">error</span>
                <span>{submitError || 'Motivos da falha na validação do lote:'}</span>
              </div>
              {submitErrors.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-[11px] font-medium">
                  {submitErrors.map((err, idx) => (
                    <li key={`${err.campo}-${idx}`}>
                      <strong>{err.campo}:</strong> {err.motivo}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Submit CTA */}
          <div className="pt-4 border-t border-surface-container flex items-center justify-end gap-3">
            <Link
              href="/painel/fornecedor"
              className="px-4 py-2.5 rounded-xl border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container transition-colors"
            >
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={submitting || (!isDemoMode && !canPublishReal)}
              className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              {submitting ? (
                <span>Publicando pregão...</span>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]">publish</span>
                  <span>
                    {isDemoMode
                      ? 'Simular Publicação no Ambiente Modelo'
                      : 'Publicar Lote no Ambiente Original'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function NovoProdutoPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-xs">Carregando formulário de lotes B2B...</div>}>
      <NovoProdutoContent />
    </Suspense>
  );
}

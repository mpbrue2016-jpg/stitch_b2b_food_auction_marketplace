import type {
  BarcodeLookupAttempt,
  BarcodeProviderId,
  GtinCatalogProduct,
  GtinFormatType,
} from '@/lib/types';
import {
  detectGtinFormat,
  isPrivateOrLocalHostname,
  sanitizeCest,
  sanitizeExternalImageUrl,
  sanitizeNcm,
} from '@/lib/gtin';

export interface ProviderQuotaConfig {
  provider: BarcodeProviderId;
  nomeExibicao: string;
  prioridade: number;
  ativo: boolean;
  limiteDiario: number;
  limiteMensal: number;
  consumoDiario: number;
  consumoMensal: number;
  dataReferenciaDiaria: string;
  mesReferenciaMensal: string;
}

export interface ProviderCallOutcome {
  provider: BarcodeProviderId;
  nomeExibicao: string;
  status: BarcodeLookupAttempt['status'];
  httpStatus?: number;
  latenciaMs: number;
  mensagem: string;
  product?: Omit<GtinCatalogProduct, 'id' | 'edicaoManual' | 'ultimaConsultaEm'>;
  rawPayload?: Record<string, unknown>;
}

const DEFAULT_PROVIDER_BASES: Record<BarcodeProviderId, string> = {
  oscbr: 'https://gtin.rscsistemas.com.br/api/v1/gtins',
  si5_global: 'https://global.si5.com.br/api/produtos',
  kodebar: 'https://api.kodebar.com.br/v1/gtins',
};

export const DEFAULT_PROVIDER_LIST: ProviderQuotaConfig[] = [
  {
    provider: 'oscbr',
    nomeExibicao: 'OSCBR API GTIN',
    prioridade: 1,
    ativo: true,
    limiteDiario: 300,
    limiteMensal: 9000,
    consumoDiario: 0,
    consumoMensal: 0,
    dataReferenciaDiaria: new Date().toISOString().slice(0, 10),
    mesReferenciaMensal: new Date().toISOString().slice(0, 7),
  },
  {
    provider: 'si5_global',
    nomeExibicao: 'SI5 Global',
    prioridade: 2,
    ativo: true,
    limiteDiario: 100,
    limiteMensal: 3000,
    consumoDiario: 0,
    consumoMensal: 0,
    dataReferenciaDiaria: new Date().toISOString().slice(0, 10),
    mesReferenciaMensal: new Date().toISOString().slice(0, 7),
  },
  {
    provider: 'kodebar',
    nomeExibicao: 'Kodebar',
    prioridade: 3,
    ativo: true,
    limiteDiario: 200,
    limiteMensal: 5000,
    consumoDiario: 0,
    consumoMensal: 0,
    dataReferenciaDiaria: new Date().toISOString().slice(0, 10),
    mesReferenciaMensal: new Date().toISOString().slice(0, 7),
  },
];

function isPlaceholderToken(val: string | undefined): boolean {
  if (!val) return true;
  const lower = val.trim().toLowerCase();
  if (!lower) return true;
  return ['placeholder', 'seu_token', 'sua_chave', 'changeme', 'example'].some((p) =>
    lower.includes(p)
  );
}

export function isProviderTokenConfigured(provider: BarcodeProviderId): boolean {
  const token = getProviderToken(provider);
  return !isPlaceholderToken(token);
}

function getProviderToken(provider: BarcodeProviderId): string | undefined {
  switch (provider) {
    case 'oscbr':
      return process.env.OSCBR_API_TOKEN || process.env.OSCBR_API_KEY;
    case 'si5_global':
      return process.env.SI5_API_TOKEN || process.env.SI5_API_KEY;
    case 'kodebar':
      return process.env.KODEBAR_API_KEY || process.env.KODEBAR_API_TOKEN;
  }
}

function getProviderBaseUrl(provider: BarcodeProviderId): string {
  let raw: string | undefined;
  switch (provider) {
    case 'oscbr':
      raw = process.env.OSCBR_API_BASE_URL;
      break;
    case 'si5_global':
      raw = process.env.SI5_API_BASE_URL;
      break;
    case 'kodebar':
      raw = process.env.KODEBAR_API_BASE_URL;
      break;
  }
  const fallback = DEFAULT_PROVIDER_BASES[provider];
  if (!raw || isPlaceholderToken(raw)) return fallback;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return fallback;
    if (isPrivateOrLocalHostname(parsed.hostname)) return fallback;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

function firstNonEmptyString(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

function extractCestValue(raw: unknown): string {
  if (Array.isArray(raw)) {
    return sanitizeCest(raw[0]);
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return sanitizeCest(obj.codigo ?? obj.cest ?? obj.code);
  }
  return sanitizeCest(raw);
}

function extractWeightLabel(data: Record<string, unknown>): string {
  const explicitWeight = firstNonEmptyString(
    data.peso,
    data.peso_liquido,
    data.peso_bruto,
    data.net_weight,
    data.gross_weight
  );
  if (explicitWeight) return explicitWeight.slice(0, 60);

  const grossVal = data.gross_weight_value ?? data.net_weight_value;
  const grossUnit = firstNonEmptyString(data.gross_weight_unit, data.net_weight_unit);
  if (grossVal !== undefined && grossVal !== null && String(grossVal).trim() !== '') {
    return `${grossVal}${grossUnit ? ` ${grossUnit}` : ''}`.trim().slice(0, 60);
  }
  return '';
}

function extractPackagingLabel(data: Record<string, unknown>): string {
  const emb = firstNonEmptyString(
    data.embalagem,
    data.packaging,
    data.unidade_medida,
    (data.unidade as Record<string, unknown> | undefined)?.descricao,
    (data.unidade as Record<string, unknown> | undefined)?.codigo
  );
  return emb.slice(0, 160);
}

function extractImageUrl(data: Record<string, unknown>): string | undefined {
  const candidates: unknown[] = [
    data.imagem_url,
    data.image_url,
    data.imagem,
    data.foto,
    data.thumbnail,
    data.url_imagem,
  ];
  if (Array.isArray(data.imagens) && data.imagens.length > 0) {
    const first = data.imagens[0];
    candidates.push(typeof first === 'string' ? first : (first as Record<string, unknown>)?.url);
  }
  for (const candidate of candidates) {
    const safe = sanitizeExternalImageUrl(candidate);
    if (safe) return safe;
  }
  return undefined;
}

function normalizeProviderPayload(
  provider: BarcodeProviderId,
  gtin: string,
  gtinTipo: GtinFormatType,
  rawJson: unknown
): Omit<GtinCatalogProduct, 'id' | 'edicaoManual' | 'ultimaConsultaEm'> | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const root = rawJson as Record<string, unknown>;
  const nested =
    (root.produto as Record<string, unknown> | undefined) ||
    (root.data as Record<string, unknown> | undefined) ||
    (Array.isArray(root.produtos) ? (root.produtos[0] as Record<string, unknown> | undefined) : undefined) ||
    root;

  if (!nested || typeof nested !== 'object') return null;

  const nome = firstNonEmptyString(
    nested.nome,
    nested.product_name,
    nested.descricao,
    nested.description,
    nested.titulo
  );
  if (!nome) return null;

  const fiscal = (nested.classificacao_fiscal || nested.fiscal || {}) as Record<string, unknown>;
  const marcaObj =
    typeof nested.marca === 'object' && nested.marca !== null
      ? (nested.marca as Record<string, unknown>)
      : null;
  const catObj =
    typeof nested.categoria === 'object' && nested.categoria !== null
      ? (nested.categoria as Record<string, unknown>)
      : null;

  const marca = firstNonEmptyString(
    marcaObj?.nome,
    marcaObj?.descricao,
    typeof nested.marca === 'string' ? nested.marca : '',
    nested.brand
  ).slice(0, 140);

  const descricao = firstNonEmptyString(
    nested.descricao_detalhada,
    nested.descricao,
    nested.description,
    nome
  ).slice(0, 1500);

  const categoria = firstNonEmptyString(
    catObj?.nome,
    catObj?.descricao,
    typeof nested.categoria === 'string' ? nested.categoria : '',
    nested.category,
    nested.ncm_descricao
  ).slice(0, 140);

  const ncm = sanitizeNcm(
    fiscal.ncm ??
      (typeof nested.ncm === 'object' && nested.ncm !== null
        ? (nested.ncm as Record<string, unknown>).codigo
        : nested.ncm)
  );
  const cest = extractCestValue(fiscal.cest ?? nested.cest);

  return {
    gtin,
    gtinTipo,
    nome: nome.slice(0, 255),
    marca,
    descricao,
    categoria,
    imagemUrl: extractImageUrl(nested),
    peso: extractWeightLabel(nested),
    embalagem: extractPackagingLabel(nested),
    ncm,
    cest,
    origemDados: provider,
  };
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; json: unknown; latenciaMs: number; networkError?: string }> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
      cache: 'no-store',
    });
    const latenciaMs = Date.now() - startedAt;
    const json = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, json, latenciaMs };
  } catch (err) {
    const latenciaMs = Date.now() - startedAt;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      json: null,
      latenciaMs,
      networkError: isAbort ? 'Tempo limite excedido (timeout 6s) na API externa.' : 'Falha de rede ao consultar provedor externo.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function querySingleExternalProvider(
  provider: BarcodeProviderId,
  nomeExibicao: string,
  gtin: string
): Promise<ProviderCallOutcome> {
  const token = getProviderToken(provider);
  if (isPlaceholderToken(token)) {
    return {
      provider,
      nomeExibicao,
      status: 'token_nao_configurado',
      latenciaMs: 0,
      mensagem: `Token de ambiente para ${nomeExibicao} não configurado no servidor.`,
    };
  }

  const gtinTipo = detectGtinFormat(gtin) || 'EAN-13';
  const baseUrl = getProviderBaseUrl(provider);
  const url = `${baseUrl}/${encodeURIComponent(gtin)}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token!.trim()}`,
  };
  if (provider === 'oscbr') {
    headers['X-Api-Key'] = token!.trim();
  }

  const resp = await fetchWithTimeout(url, headers);

  if (resp.networkError) {
    return {
      provider,
      nomeExibicao,
      status: 'erro_provedor',
      httpStatus: resp.status,
      latenciaMs: resp.latenciaMs,
      mensagem: resp.networkError,
    };
  }

  if (resp.status === 401 || resp.status === 403) {
    return {
      provider,
      nomeExibicao,
      status: 'erro_autenticacao',
      httpStatus: resp.status,
      latenciaMs: resp.latenciaMs,
      mensagem: `Falha de autenticação (${resp.status}) em ${nomeExibicao}. Verifique o token configurado no servidor.`,
    };
  }

  if (resp.status === 429) {
    return {
      provider,
      nomeExibicao,
      status: 'franquia_esgotada',
      httpStatus: 429,
      latenciaMs: resp.latenciaMs,
      mensagem: `Franquia ou limite de requisições atingido em ${nomeExibicao} (HTTP 429).`,
    };
  }

  if (resp.status === 404) {
    return {
      provider,
      nomeExibicao,
      status: 'nao_encontrado',
      httpStatus: 404,
      latenciaMs: resp.latenciaMs,
      mensagem: `Código ${gtin} não localizado na base ${nomeExibicao}.`,
    };
  }

  if (!resp.ok) {
    const errMsg =
      resp.json && typeof resp.json === 'object'
        ? firstNonEmptyString(
            (resp.json as Record<string, unknown>).mensagem,
            (resp.json as Record<string, unknown>).message,
            (resp.json as Record<string, unknown>).error
          )
        : '';

    if (
      resp.json &&
      typeof resp.json === 'object' &&
      (resp.json as Record<string, unknown>).motivo === 'circulacao_restrita'
    ) {
      return {
        provider,
        nomeExibicao,
        status: 'circulacao_restrita',
        httpStatus: resp.status,
        latenciaMs: resp.latenciaMs,
        mensagem: errMsg || 'Código de circulação restrita (uso interno de loja).',
      };
    }

    return {
      provider,
      nomeExibicao,
      status: 'erro_provedor',
      httpStatus: resp.status,
      latenciaMs: resp.latenciaMs,
      mensagem: errMsg || `Resposta HTTP ${resp.status} de ${nomeExibicao}.`,
    };
  }

  const normalized = normalizeProviderPayload(provider, gtin, gtinTipo, resp.json);
  if (!normalized) {
    return {
      provider,
      nomeExibicao,
      status: 'nao_encontrado',
      httpStatus: resp.status,
      latenciaMs: resp.latenciaMs,
      mensagem: `${nomeExibicao} retornou sem dados cadastrais para ${gtin}.`,
    };
  }

  return {
    provider,
    nomeExibicao,
    status: 'encontrado',
    httpStatus: resp.status,
    latenciaMs: resp.latenciaMs,
    mensagem: `Produto localizado via ${nomeExibicao}.`,
    product: normalized,
    rawPayload:
      resp.json && typeof resp.json === 'object'
        ? (resp.json as Record<string, unknown>)
        : undefined,
  };
}

/**
 * Catálogo demonstrativo isolado para o Ambiente Modelo (env=modelo),
 * incluindo exemplos reais de EAN-8, GTIN-12, EAN-13 e GTIN-14 com zeros à esquerda.
 */
const DEMO_GTIN_CATALOG: Record<string, Omit<GtinCatalogProduct, 'id' | 'edicaoManual' | 'ultimaConsultaEm'>> = {
  '7896089011357': {
    gtin: '7896089011357',
    gtinTipo: 'EAN-13',
    nome: 'Café Pilão Tradicional Almofada 500g',
    marca: 'Pilão (JDE)',
    descricao: 'Café torrado e moído tradicional, embalagem alto vácuo/almofada de 500g para varejo alimentar.',
    categoria: 'Alimentos Secos & Mercearia',
    imagemUrl: '/images/lotes/lote-418-cafe.webp',
    peso: '500 g',
    embalagem: 'Fardo c/ 10 pacotes de 500g',
    ncm: '09012100',
    cest: '1709600',
    origemDados: 'modelo_demo',
  },
  '07891000325858': {
    gtin: '07891000325858',
    gtinTipo: 'GTIN-14',
    nome: 'Leite Condensado Moça Integral Caixa Coletiva 27x395g (DUN-14 c/ Zero à Esquerda)',
    marca: 'Nestlé / Moça',
    descricao: 'Caixa logística master DUN-14 preservando zero à esquerda (07891000325858) com 27 latas/TP de 395g.',
    categoria: 'Laticínios & Frios',
    imagemUrl: '/images/lotes/lote-8501-leite.webp',
    peso: '10,665 kg',
    embalagem: 'Caixa Master DUN-14 c/ 27 un de 395g',
    ncm: '04029900',
    cest: '1702100',
    origemDados: 'modelo_demo',
  },
  '00123457': {
    gtin: '00123457',
    gtinTipo: 'EAN-8',
    nome: 'Snack Display Compacto EAN-8 (Exemplo Zeros à Esquerda)',
    marca: 'Linha Compacta B2B',
    descricao: 'Exemplo didático EAN-8 iniciando com 00 (zeros à esquerda preservados integralmente).',
    categoria: 'Doces, Biscoitos & Bomboniere',
    imagemUrl: '/images/lotes/lote-bombons-250g.webp',
    peso: '85 g',
    embalagem: 'Display c/ 24 un de 85g',
    ncm: '19053100',
    cest: '1705600',
    origemDados: 'modelo_demo',
  },
  '012345678905': {
    gtin: '012345678905',
    gtinTipo: 'GTIN-12',
    nome: 'Molho Especial Importado UPC-A / GTIN-12 (Exemplo Zero Inicial)',
    marca: 'Global Pantry Import',
    descricao: 'Exemplo didático GTIN-12 (UPC-A) iniciando com 0, preservado como string de 12 dígitos.',
    categoria: 'Óleos, Azeites & Gorduras',
    imagemUrl: '/images/lotes/lote-8492-oleo.webp',
    peso: '350 ml',
    embalagem: 'Caixa c/ 12 frascos de 350ml',
    ncm: '21039099',
    cest: '1704200',
    origemDados: 'modelo_demo',
  },
  '7891150054127': {
    gtin: '7891150054127',
    gtinTipo: 'EAN-13',
    nome: 'Detergente Líquido Neutro 500ml (Linha Limpeza)',
    marca: 'Ypê / LimpMais',
    descricao: 'Detergente líquido concentrado neutro 500ml em caixa coletiva para supermercados e atacarejos.',
    categoria: 'Higiene & Limpeza',
    imagemUrl: '/images/lotes/lote-detergente-500ml.webp',
    peso: '500 ml',
    embalagem: 'Caixa c/ 24 frascos de 500ml',
    ncm: '34025000',
    cest: '1100500',
    origemDados: 'modelo_demo',
  },
};

export function lookupDemoGtinProduct(gtin: string): GtinCatalogProduct | null {
  const hit = DEMO_GTIN_CATALOG[gtin];
  if (!hit) return null;
  return {
    ...hit,
    edicaoManual: false,
    ultimaConsultaEm: new Date().toISOString(),
  };
}

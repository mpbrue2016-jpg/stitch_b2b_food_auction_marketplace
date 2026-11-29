import type { GtinDataOrigin, GtinFormatType } from '@/lib/types';

export interface BarcodeValidationResult {
  valid: boolean;
  gtin: string;
  format: GtinFormatType | null;
  restrictedCirculation: boolean;
  error?: string;
}

const VALID_GTIN_LENGTHS = new Set([8, 12, 13, 14]);

/**
 * Normaliza o código de barras estritamente como string,
 * removendo apenas separadores não numéricos e preservando todos os zeros à esquerda.
 */
export function normalizeGtinString(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '').slice(0, 14);
}

export function detectGtinFormat(gtin: string): GtinFormatType | null {
  switch (gtin.length) {
    case 8:
      return 'EAN-8';
    case 12:
      return 'GTIN-12';
    case 13:
      return 'EAN-13';
    case 14:
      return 'GTIN-14';
    default:
      return null;
  }
}

/**
 * Validação oficial do dígito verificador GS1 (Módulo 10) para EAN-8, GTIN-12, EAN-13 e GTIN-14.
 * Preserva integralmente os zeros à esquerda.
 */
export function isValidGs1CheckDigit(gtin: string): boolean {
  if (!/^\d+$/.test(gtin) || !VALID_GTIN_LENGTHS.has(gtin.length)) {
    return false;
  }
  const digits = gtin.split('').map(Number);
  const checkDigit = digits[digits.length - 1];
  const body = digits.slice(0, -1);

  let sum = 0;
  // Da direita para a esquerda (sem o dígito verificador): posições alternam pesos 3 e 1
  for (let i = body.length - 1, pos = 0; i >= 0; i--, pos++) {
    const weight = pos % 2 === 0 ? 3 : 1;
    sum += body[i] * weight;
  }
  const expected = (10 - (sum % 10)) % 10;
  return checkDigit === expected;
}

export function isRestrictedCirculationGtin(gtin: string): boolean {
  if (gtin.length === 13) {
    const prefix2 = Number(gtin.slice(0, 2));
    return prefix2 >= 20 && prefix2 <= 29;
  }
  if (gtin.length === 14) {
    const prefix = Number(gtin.slice(1, 3));
    return prefix >= 20 && prefix <= 29;
  }
  return false;
}

export function validateBarcodeInput(raw: unknown): BarcodeValidationResult {
  const gtin = normalizeGtinString(typeof raw === 'string' ? raw : String(raw ?? ''));
  if (!gtin) {
    return {
      valid: false,
      gtin: '',
      format: null,
      restrictedCirculation: false,
      error: 'Informe um código de barras válido (EAN-8, GTIN-12, EAN-13 ou GTIN-14).',
    };
  }

  const format = detectGtinFormat(gtin);
  if (!format) {
    return {
      valid: false,
      gtin,
      format: null,
      restrictedCirculation: false,
      error: `Tamanho inválido (${gtin.length} dígitos). Aceito somente EAN-8 (8), GTIN-12 (12), EAN-13 (13) ou GTIN-14/DUN-14 (14).`,
    };
  }

  if (/^0+$/.test(gtin)) {
    return {
      valid: false,
      gtin,
      format,
      restrictedCirculation: false,
      error: 'Código de barras composto apenas por zeros não é permitido.',
    };
  }

  if (!isValidGs1CheckDigit(gtin)) {
    return {
      valid: false,
      gtin,
      format,
      restrictedCirculation: false,
      error: `Dígito verificador GS1 inválido para ${format} (${gtin}). Confira todos os dígitos.`,
    };
  }

  return {
    valid: true,
    gtin,
    format,
    restrictedCirculation: isRestrictedCirculationGtin(gtin),
  };
}

export function formatGtinOriginLabel(origin: GtinDataOrigin | string | undefined): string {
  switch (origin) {
    case 'oscbr':
      return 'OSCBR API GTIN';
    case 'si5_global':
      return 'SI5 Global';
    case 'kodebar':
      return 'Kodebar';
    case 'cache_memoria_24h':
      return 'Cache Local Backend (24h)';
    case 'cache_supabase':
      return 'Cache Local (Supabase)';
    case 'manual':
      return 'Cadastro Manual';
    case 'modelo_demo':
      return 'Simulação (Ambiente Modelo)';
    case 'validacao_gs1':
      return 'Validação GS1';
    case 'nenhum':
      return 'Sem Provedor Ativo';
    default:
      return 'Catálogo GS1';
  }
}

export function sanitizeNcm(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const digits = String(raw).replace(/\D/g, '').slice(0, 8);
  return digits;
}

export function sanitizeCest(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const digits = String(raw).replace(/\D/g, '').slice(0, 7);
  return digits;
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  const match172 = host.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function sanitizeExternalImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return undefined;

  if (trimmed.startsWith('/images/') && !trimmed.includes('..') && /^\/images\/[a-zA-Z0-9/_.-]+$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    if (isPrivateOrLocalHostname(parsed.hostname)) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

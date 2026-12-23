import { isPrivateOrLocalHostname } from './gtin.ts';
import { generatePixEmvPayload } from './pix-emv.ts';

export type PspProviderId = 'static_emv' | 'asaas' | 'efi' | 'starkbank' | 'custom_http';

export interface CreatePixChargeInput {
  amount: number;
  txid: string;
  description: string;
  orderCode: string;
  buyerId: string;
  supplierId: string;
  commissionAmount: number;
  supplierNetAmount: number;
  expirationSeconds?: number;
}

export interface PixChargeResult {
  provider: PspProviderId;
  txid: string;
  pixCopiaCola: string;
  expiresAt: string;
  isDynamicPsp: boolean;
}

export function getPspConfiguration(): {
  provider: PspProviderId;
  dynamicPspConfigured: boolean;
  baseUrl: string;
} {
  const rawProvider = (process.env.PSP_PROVIDER || 'static_emv').trim().toLowerCase();
  const validProviders: PspProviderId[] = ['static_emv', 'asaas', 'efi', 'starkbank', 'custom_http'];
  const provider: PspProviderId = validProviders.includes(rawProvider as PspProviderId)
    ? (rawProvider as PspProviderId)
    : 'static_emv';

  const baseUrl = (process.env.PSP_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.PSP_API_KEY || '').trim();
  const dynamicPspConfigured = provider !== 'static_emv' && Boolean(baseUrl) && Boolean(apiKey);

  return { provider, dynamicPspConfigured, baseUrl };
}

function assertSafePspUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('PSP_API_BASE_URL deve utilizar protocolo HTTPS.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('PSP_API_BASE_URL não pode apontar para endereços privados ou locais.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export async function createPixCharge(input: CreatePixChargeInput): Promise<PixChargeResult> {
  const cfg = getPspConfiguration();
  const expirationSec = Math.max(300, Math.min(86400, input.expirationSeconds ?? 1800));
  const expiresAt = new Date(Date.now() + expirationSec * 1000).toISOString();

  if (cfg.dynamicPspConfigured) {
    const safeBaseUrl = assertSafePspUrl(cfg.baseUrl);
    const apiKey = (process.env.PSP_API_KEY || '').trim();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(`${safeBaseUrl}/charges/pix`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Idempotency-Key': input.txid,
          'X-PSP-Provider': cfg.provider,
        },
        body: JSON.stringify({
          txid: input.txid,
          amount: Number(input.amount.toFixed(2)),
          expirationSeconds: expirationSec,
          description: input.description,
          orderCode: input.orderCode,
          split: {
            buyerId: input.buyerId,
            supplierId: input.supplierId,
            platformCommission: input.commissionAmount,
            supplierNet: input.supplierNetAmount,
          },
        }),
      });

      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok || !data?.pixCopiaCola) {
        throw new Error(
          (typeof data?.error === 'string' && data.error) ||
            `Falha ao gerar cobrança PIX no provedor ${cfg.provider} (HTTP ${response.status}).`
        );
      }

      return {
        provider: cfg.provider,
        txid: String(data.txid || input.txid),
        pixCopiaCola: String(data.pixCopiaCola),
        expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : expiresAt,
        isDynamicPsp: true,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  const pixKey = process.env.PIX_ESCROW_KEY?.trim();
  if (!pixKey) {
    throw new Error('PIX_ESCROW_KEY não configurada para geração de cobrança PIX.');
  }

  const pixCopiaCola = generatePixEmvPayload({
    amount: input.amount,
    txid: input.txid,
    description: input.description,
    pixKey,
  });

  return {
    provider: 'static_emv',
    txid: input.txid,
    pixCopiaCola,
    expiresAt,
    isDynamicPsp: false,
  };
}

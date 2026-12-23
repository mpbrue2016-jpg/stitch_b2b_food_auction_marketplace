import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';
import { isValidCnpjDigits, isValidCpfDigits } from './format.ts';

export { isValidCnpjDigits, isValidCpfDigits };

export function buildSha256Hash(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function buildAuditHash(protocolo: string, eventType: string, payload: unknown): string {
  const canonical = JSON.stringify({
    protocolo,
    eventType,
    payload,
    timestamp: new Date().toISOString(),
  });
  return buildSha256Hash(canonical);
}

export function extractClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim().slice(0, 45);
  }
  return (req.headers.get('x-real-ip') || '127.0.0.1').slice(0, 45);
}

export function safeCompareSecrets(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function buildHmacSha256Signature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function verifyHmacSha256Webhook(params: {
  rawBody: string;
  signatureHeader: string;
  secret: string;
  timestampHeader?: string | null;
  maxSkewSeconds?: number;
  nowMs?: number;
}): { ok: boolean; error?: string } {
  const rawSig = params.signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!rawSig || !/^[a-f0-9]{64}$/.test(rawSig)) {
    return { ok: false, error: 'Cabeçalho de assinatura HMAC-SHA256 inválido.' };
  }

  const maxSkewSeconds = params.maxSkewSeconds ?? 300;
  const nowMs = params.nowMs ?? Date.now();
  let signedMessage = params.rawBody;

  if (params.timestampHeader && params.timestampHeader.trim()) {
    const rawTs = params.timestampHeader.trim();
    const numericTs = Number(rawTs);
    let tsMs: number;
    if (Number.isFinite(numericTs)) {
      tsMs = numericTs > 1e12 ? numericTs : numericTs * 1000;
    } else {
      tsMs = new Date(rawTs).getTime();
    }
    if (Number.isNaN(tsMs)) {
      return { ok: false, error: 'Timestamp do webhook inválido.' };
    }
    if (Math.abs(nowMs - tsMs) > maxSkewSeconds * 1000) {
      return { ok: false, error: 'Webhook expirado (fora da janela anti-replay).' };
    }
    signedMessage = `${rawTs}.${params.rawBody}`;
  }

  const expected = buildHmacSha256Signature(signedMessage, params.secret);
  if (!safeCompareSecrets(rawSig, expected)) {
    return { ok: false, error: 'Assinatura HMAC-SHA256 do webhook não confere.' };
  }

  return { ok: true };
}

import { NextRequest, NextResponse } from 'next/server';
import { askGeminiB2B, analyzeLotPricing, generateProductDescription } from '@/lib/gemini';
import { getAuthenticatedUserAndProfile, isSupabaseServerConfigured } from '@/lib/supabase/server';
import { extractClientIp } from '@/lib/security';

const AI_RATE_WINDOW_MS = 60_000;
const MAX_AI_REQ_PER_USER_PER_MIN = 15;
const MAX_AI_REQ_PER_IP_PER_MIN = 30;
const MAX_PROMPT_LENGTH = 2000;

interface RateBucket {
  timestamps: number[];
}

const globalAiState = globalThis as typeof globalThis & {
  __varejistaAiRateByUser?: Map<string, RateBucket>;
  __varejistaAiRateByIp?: Map<string, RateBucket>;
};

const aiRateByUser = (globalAiState.__varejistaAiRateByUser ??= new Map());
const aiRateByIp = (globalAiState.__varejistaAiRateByIp ??= new Map());

function checkRateLimit(store: Map<string, RateBucket>, key: string, maxLimit: number): number | null {
  const now = Date.now();
  const bucket = store.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < AI_RATE_WINDOW_MS);
  if (bucket.timestamps.length >= maxLimit) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((AI_RATE_WINDOW_MS - (now - oldest)) / 1000));
    store.set(key, bucket);
    return retryAfterSec;
  }
  bucket.timestamps.push(now);
  store.set(key, bucket);
  return null;
}

export async function POST(req: NextRequest) {
  try {
    if (!isSupabaseServerConfigured) {
      return NextResponse.json(
        { error: 'Ambiente de autenticação não configurado para consultas de IA.' },
        { status: 503 }
      );
    }

    const clientIp = extractClientIp(req);
    const ipRetry = checkRateLimit(aiRateByIp, clientIp, MAX_AI_REQ_PER_IP_PER_MIN);
    if (ipRetry !== null) {
      return NextResponse.json(
        { error: `Limite de requisições atingido. Aguarde ${ipRetry}s.` },
        { status: 429, headers: { 'Retry-After': String(ipRetry) } }
      );
    }

    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user) {
      return NextResponse.json(
        { error: 'Autenticação obrigatória para utilizar o Assistente IA B2B.' },
        { status: 401 }
      );
    }

    const userRetry = checkRateLimit(aiRateByUser, ctx.user.id, MAX_AI_REQ_PER_USER_PER_MIN);
    if (userRetry !== null) {
      return NextResponse.json(
        { error: `Limite de consultas por minuto atingido. Aguarde ${userRetry}s.` },
        { status: 429, headers: { 'Retry-After': String(userRetry) } }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
    }

    const { prompt, mode, lotTitle, currentBid, marketRef, productName, brand, packaging } = body;

    let reply: string;

    if (mode === 'description' && productName) {
      reply = await generateProductDescription(
        String(productName).slice(0, 200),
        String(brand || '').slice(0, 120),
        String(packaging || '').slice(0, 160)
      );
    } else if (mode === 'pricing' && lotTitle) {
      reply = await analyzeLotPricing(
        String(lotTitle).slice(0, 200),
        Number(currentBid || 0),
        Number(marketRef || 0)
      );
    } else {
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return NextResponse.json({ error: 'Prompt não informado.' }, { status: 400 });
      }
      if (prompt.trim().length > MAX_PROMPT_LENGTH) {
        return NextResponse.json(
          { error: `Prompt excede o limite de ${MAX_PROMPT_LENGTH} caracteres.` },
          { status: 400 }
        );
      }
      reply = await askGeminiB2B(prompt.trim());
    }

    return NextResponse.json({ reply });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha ao processar requisição analítica.';
    const status = message.includes('GEMINI_API_KEY') ? 503 : 502;
    console.error('Erro na rota /api/ai:', error);
    return NextResponse.json({ error: message }, { status });
  }
}

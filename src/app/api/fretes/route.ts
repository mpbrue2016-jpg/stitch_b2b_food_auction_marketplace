import { NextRequest, NextResponse } from 'next/server';
import { estimateB2BFreight } from '@/lib/freight-calculator';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Parâmetros inválidos para cotação.' }, { status: 400 });
    }

    const ufOrigem = String(body.ufOrigem || 'SP').trim().toUpperCase().slice(0, 2);
    const ufDestino = String(body.ufDestino || 'SP').trim().toUpperCase().slice(0, 2);
    const paletes = Number(body.paletes || 1);
    const caixas = body.caixas !== undefined ? Number(body.caixas) : undefined;
    const pesoKg = body.pesoKg !== undefined ? Number(body.pesoKg) : undefined;
    const refrigerado = Boolean(body.refrigerado);

    if (ufOrigem.length !== 2 || ufDestino.length !== 2) {
      return NextResponse.json(
        { error: 'Informe UF de origem e destino válidas (2 letras).' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(paletes) || paletes < 1 || paletes > 32) {
      return NextResponse.json(
        { error: 'Quantidade de paletes deve estar entre 1 e 32.' },
        { status: 400 }
      );
    }

    const result = estimateB2BFreight({
      ufOrigem,
      ufDestino,
      paletes,
      caixas,
      pesoKg,
      refrigerado,
    });

    return NextResponse.json({
      ufOrigem,
      ufDestino,
      ...result,
      estimativaReferencial: true,
    });
  } catch (err) {
    console.error('Erro em POST /api/fretes:', err);
    return NextResponse.json({ error: 'Erro interno ao calcular estimativa de frete.' }, { status: 500 });
  }
}

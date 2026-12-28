import { NextRequest, NextResponse } from 'next/server';
import { consultCnpjReceitaFederal } from '@/lib/cnpj-receita';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawCnpj = searchParams.get('cnpj') || '';

  const outcome = await consultCnpjReceitaFederal(rawCnpj);
  if (!outcome.ok) {
    return NextResponse.json(
      {
        error: outcome.error,
        reason: outcome.reason,
        motivos: outcome.motivos,
        verified: false,
        eligible: false,
        ...(outcome.data ? outcome.data : {}),
      },
      { status: outcome.httpStatus }
    );
  }

  return NextResponse.json({
    ...outcome.data,
    eligible: true,
  });
}

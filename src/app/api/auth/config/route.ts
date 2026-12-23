import { NextResponse } from 'next/server';
import { resolveSupabasePublicEnv } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { url, anonKey, configured } = resolveSupabasePublicEnv();
  return NextResponse.json(
    {
      configured,
      supabaseUrl: configured ? url : null,
      supabaseAnonKey: configured ? anonKey : null,
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}

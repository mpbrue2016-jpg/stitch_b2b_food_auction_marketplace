import { NextResponse } from 'next/server';
import { resolveSupabasePublicEnv } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { url, anonKey, configured, missing } = resolveSupabasePublicEnv();

  let authReachable = false;
  let schemaReady = false;
  const missingChecks: string[] = [];

  if (configured) {
    try {
      const authRes = await fetch(`${url}/auth/v1/health`, {
        headers: { apikey: anonKey },
        cache: 'no-store',
      });
      authReachable = authRes.ok;
    } catch {
      authReachable = false;
    }

    try {
      const [auctionsRes, ordersRes, ticketsRes] = await Promise.all([
        fetch(`${url}/rest/v1/auctions?select=id,is_demo&limit=1`, {
          headers: { apikey: anonKey },
          cache: 'no-store',
        }),
        fetch(`${url}/rest/v1/orders?select=id,payment_status&limit=1`, {
          headers: { apikey: anonKey },
          cache: 'no-store',
        }),
        fetch(`${url}/rest/v1/support_tickets?select=id&limit=1`, {
          headers: { apikey: anonKey },
          cache: 'no-store',
        }),
      ]);

      if (!auctionsRes.ok) missingChecks.push('auctions.is_demo');
      if (!ordersRes.ok) missingChecks.push('orders.payment_status');
      if (!ticketsRes.ok) missingChecks.push('support_tickets');
      schemaReady = missingChecks.length === 0;
    } catch {
      schemaReady = false;
      missingChecks.push('rest_unreachable');
    }
  }

  return NextResponse.json(
    {
      ok: true,
      service: 'varejista-online',
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      supabaseConfigured: configured,
      missingEnvVars: missing,
      authReachable,
      schemaReady,
      pendingMigrationsDetected: missingChecks.length > 0 ? missingChecks : [],
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}

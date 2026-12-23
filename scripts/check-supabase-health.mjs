import fs from 'node:fs';
import path from 'node:path';

function loadEnv() {
  const merged = { ...process.env };
  for (const fileName of ['.env', '.env.local']) {
    const fullPath = path.join(process.cwd(), fileName);
    if (!fs.existsSync(fullPath)) continue;
    const raw = fs.readFileSync(fullPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (val && !merged[key]) merged[key] = val;
    }
  }
  return merged;
}

const env = loadEnv();
const url = (env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').trim();
const key = (
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  env.SUPABASE_ANON_KEY ||
  ''
).trim();

if (!url || !key) {
  console.error('❌ Variáveis do Supabase ausentes (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).');
  process.exit(1);
}

const checks = [
  { name: 'GoTrue Auth Health', endpoint: '/auth/v1/health' },
  { name: 'Tabela categories (schema inicial)', endpoint: '/rest/v1/categories?select=id&limit=1' },
  { name: 'Tabela negotiation_proposals (migration 20261117)', endpoint: '/rest/v1/negotiation_proposals?select=id&limit=1' },
  { name: 'Tabela auctions.is_demo (migration 20261120)', endpoint: '/rest/v1/auctions?select=id,is_demo&limit=1' },
  { name: 'Tabela system_settings (schema inicial/20261122)', endpoint: '/rest/v1/system_settings?select=id&limit=1' },
  { name: 'Tabela gtin_catalog_cache (migration 20261123)', endpoint: '/rest/v1/gtin_catalog_cache?select=gtin&limit=1' },
  { name: 'Tabela api_logs (migration 20261124)', endpoint: '/rest/v1/api_logs?select=id&limit=1' },
];

let hasFailures = false;
console.log('🔎 Verificando Supabase remoto...');

for (const check of checks) {
  try {
    const res = await fetch(`${url}${check.endpoint}`, {
      headers: { apikey: key },
    });
    if (res.ok) {
      console.log(`  ✅ ${check.name} -> HTTP ${res.status}`);
    } else {
      hasFailures = true;
      const body = await res.text();
      console.log(`  ⚠️  ${check.name} -> HTTP ${res.status} (${body})`);
    }
  } catch (err) {
    hasFailures = true;
    console.log(`  ❌ ${check.name} -> Erro de rede: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (hasFailures) {
  console.log('\nℹ️  Algumas migrations em supabase/migrations/ ainda precisam ser aplicadas no projeto Supabase remoto (`supabase link` + `supabase db push` ou via SQL Editor).');
  process.exitCode = 1;
} else {
  console.log('\n✅ Supabase Auth e todas as migrations verificadas com sucesso!');
}

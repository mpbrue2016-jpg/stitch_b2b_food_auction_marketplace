const PLACEHOLDER_URL_FRAGMENTS = [
  'placeholder',
  'sua-instancia',
  'sua_instancia',
  'seu-projeto',
  'seu_projeto',
  'your-project',
  'your_project',
  'your-supabase',
  'example.supabase.co',
  'example.com',
  '<',
  '>',
  '{',
  '}',
];

const PLACEHOLDER_KEY_FRAGMENTS = [
  'placeholder',
  'sua-chave',
  'sua_chave',
  'seu-token',
  'seu_token',
  'your-anon',
  'your_anon',
  'your-service',
  'your_service',
  'your-supabase',
  'changeme',
  '<',
  '>',
  '{',
  '}',
];

function normalizeEnvCandidate(raw?: string | null): string {
  if (!raw) return '';
  let val = raw.trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

export function isValidSupabaseUrl(rawUrl?: string | null): boolean {
  const trimmed = normalizeEnvCandidate(rawUrl);
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_URL_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    if (host !== 'localhost' && host !== '127.0.0.1' && !host.includes('.')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isValidSupabaseKey(rawKey?: string | null): boolean {
  const trimmed = normalizeEnvCandidate(rawKey);
  if (!trimmed) return false;
  if (trimmed.length < 20) return false;
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_KEY_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
    return false;
  }
  return true;
}

export function isConfiguredSupabaseEnv(
  rawUrl?: string | null,
  rawKey?: string | null
): boolean {
  return isValidSupabaseUrl(rawUrl) && isValidSupabaseKey(rawKey);
}

function firstValidValue(candidates: Array<string | undefined | null>, validator: (v?: string | null) => boolean): string {
  for (const candidate of candidates) {
    const normalized = normalizeEnvCandidate(candidate);
    if (validator(normalized)) {
      return normalized;
    }
  }
  return '';
}

export function resolveSupabasePublicEnv(): {
  url: string;
  anonKey: string;
  configured: boolean;
  missing: string[];
} {
  const url = firstValidValue(
    [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_URL],
    isValidSupabaseUrl
  ).replace(/\/+$/, '');
  const anonKey = firstValidValue(
    [
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      process.env.SUPABASE_ANON_KEY,
      process.env.SUPABASE_PUBLISHABLE_DEFAULT_KEY,
      process.env.SUPABASE_PUBLISHABLE_KEY,
    ],
    isValidSupabaseKey
  );
  const missing: string[] = [];
  if (!url) missing.push('NEXT_PUBLIC_SUPABASE_URL');
  if (!anonKey) missing.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
    missing,
  };
}

export function resolveSupabaseAdminEnv(): {
  url: string;
  serviceRoleKey: string;
  configured: boolean;
} {
  const url = firstValidValue(
    [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_URL],
    isValidSupabaseUrl
  );
  const serviceRoleKey = firstValidValue(
    [process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.SUPABASE_SECRET_KEY],
    isValidSupabaseKey
  );
  return {
    url,
    serviceRoleKey,
    configured: Boolean(url && serviceRoleKey),
  };
}

import type { GtinCatalogProduct } from '@/lib/types';
import { isPrivateOrLocalHostname } from '@/lib/gtin';

export const GTIN_LOCAL_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const GTIN_LOCAL_CACHE_TTL_SEC = 24 * 60 * 60;
const MAX_LOCAL_CACHE_ENTRIES = 5000;

export interface GtinLocalCacheEntry {
  gtin: string;
  found: boolean;
  product?: GtinCatalogProduct;
  originalOrigin: string;
  cachedAt: number;
  expiresAt: number;
}

export interface GtinLocalCacheStats {
  activeEntries: number;
  hits: number;
  misses: number;
  hitRatePercent: number;
  ttlHours: number;
  backend: 'redis_e_memoria' | 'memoria_temporaria';
}

const globalCacheState = globalThis as typeof globalThis & {
  __varejistaGtinCacheMap?: Map<string, GtinLocalCacheEntry>;
  __varejistaGtinCacheMetrics?: { hits: number; misses: number };
};

const memoryCache = (globalCacheState.__varejistaGtinCacheMap ??= new Map());
const cacheMetrics = (globalCacheState.__varejistaGtinCacheMetrics ??= {
  hits: 0,
  misses: 0,
});

function getRedisRestConfig(): { url: string; token: string } | null {
  const rawUrl = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.REDIS_REST_URL ||
    ''
  ).trim();
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.REDIS_REST_TOKEN ||
    ''
  ).trim();

  if (!rawUrl || !token) return null;
  const lower = rawUrl.toLowerCase();
  if (lower.includes('placeholder') || lower.includes('example')) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    return { url: parsed.toString().replace(/\/+$/, ''), token };
  } catch {
    return null;
  }
}

function purgeExpiredMemoryEntries(now = Date.now()) {
  memoryCache.forEach((entry, key) => {
    if (now >= entry.expiresAt) {
      memoryCache.delete(key);
    }
  });
}

async function redisRestGet(key: string): Promise<GtinLocalCacheEntry | null> {
  const cfg = getRedisRestConfig();
  if (!cfg) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { result?: string | null } | null;
    if (!data?.result) return null;
    const parsed = JSON.parse(data.result) as GtinLocalCacheEntry;
    if (!parsed || typeof parsed.expiresAt !== 'number' || Date.now() >= parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function redisRestSet(key: string, entry: GtinLocalCacheEntry): Promise<void> {
  const cfg = getRedisRestConfig();
  if (!cfg) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    await fetch(`${cfg.url}/set/${encodeURIComponent(key)}?EX=${GTIN_LOCAL_CACHE_TTL_SEC}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(entry),
      signal: controller.signal,
    });
  } catch {
    // Fallback silencioso para memória local
  } finally {
    clearTimeout(timer);
  }
}

async function redisRestDel(key: string): Promise<void> {
  const cfg = getRedisRestConfig();
  if (!cfg) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    await fetch(`${cfg.url}/del/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: controller.signal,
    });
  } catch {
    // non-fatal
  } finally {
    clearTimeout(timer);
  }
}

export async function getGtinFromLocalCache(gtin: string): Promise<{
  entry: GtinLocalCacheEntry;
  layer: 'memoria_24h' | 'redis_24h';
} | null> {
  const now = Date.now();
  const memHit = memoryCache.get(gtin);
  if (memHit) {
    if (now < memHit.expiresAt) {
      // Atualiza ordem LRU no Map
      memoryCache.delete(gtin);
      memoryCache.set(gtin, memHit);
      cacheMetrics.hits += 1;
      return { entry: memHit, layer: 'memoria_24h' };
    }
    memoryCache.delete(gtin);
  }

  const redisHit = await redisRestGet(`gtin:v1:${gtin}`);
  if (redisHit) {
    setMemoryEntry(gtin, redisHit);
    cacheMetrics.hits += 1;
    return { entry: redisHit, layer: 'redis_24h' };
  }

  cacheMetrics.misses += 1;
  return null;
}

function setMemoryEntry(gtin: string, entry: GtinLocalCacheEntry) {
  const now = Date.now();
  if (memoryCache.size >= MAX_LOCAL_CACHE_ENTRIES) {
    purgeExpiredMemoryEntries(now);
    while (memoryCache.size >= MAX_LOCAL_CACHE_ENTRIES) {
      const oldestKey = memoryCache.keys().next().value;
      if (!oldestKey) break;
      memoryCache.delete(oldestKey);
    }
  }
  if (memoryCache.has(gtin)) {
    memoryCache.delete(gtin);
  }
  memoryCache.set(gtin, entry);
}

export async function setGtinInLocalCache(input: {
  gtin: string;
  found: boolean;
  product?: GtinCatalogProduct;
  originalOrigin: string;
}): Promise<GtinLocalCacheEntry> {
  const now = Date.now();
  const entry: GtinLocalCacheEntry = {
    gtin: input.gtin,
    found: input.found,
    product: input.product,
    originalOrigin: input.originalOrigin,
    cachedAt: now,
    expiresAt: now + GTIN_LOCAL_CACHE_TTL_MS,
  };
  setMemoryEntry(input.gtin, entry);
  await redisRestSet(`gtin:v1:${input.gtin}`, entry);
  return entry;
}

export async function invalidateGtinInLocalCache(gtin: string): Promise<void> {
  memoryCache.delete(gtin);
  await redisRestDel(`gtin:v1:${gtin}`);
}

export function clearGtinLocalCache(): number {
  const cleared = memoryCache.size;
  memoryCache.clear();
  cacheMetrics.hits = 0;
  cacheMetrics.misses = 0;
  return cleared;
}

export function getGtinLocalCacheStats(): GtinLocalCacheStats {
  purgeExpiredMemoryEntries();
  const total = cacheMetrics.hits + cacheMetrics.misses;
  return {
    activeEntries: memoryCache.size,
    hits: cacheMetrics.hits,
    misses: cacheMetrics.misses,
    hitRatePercent: total > 0 ? Math.round((cacheMetrics.hits / total) * 100) : 0,
    ttlHours: 24,
    backend: getRedisRestConfig() ? 'redis_e_memoria' : 'memoria_temporaria',
  };
}

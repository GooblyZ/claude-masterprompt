// Prompt cache state, from the engine's own isWarm / expiresAt / ttl.
// The bar never keeps the cache warm and never sends anything to refresh it.

import type { UsageSnapshot } from '../../types'

export type CacheState = 'warm' | 'expiring' | 'cold' | 'unknown'

export type CacheView = {
  state: CacheState
  /** Milliseconds until expiry, while warm or expiring. */
  remaining?: number
  ttl?: string
  missCause?: string
}

/** '5m' -> 300000, '1h' -> 3600000, '30s' -> 30000; unknown -> undefined. */
export function ttlToMs(ttl: string | undefined): number | undefined {
  const m = /^(\d+(?:\.\d+)?)\s*([smhd])$/i.exec(String(ttl ?? '').trim())
  if (!m) return undefined
  const n = Number(m[1] ?? '0')
  const unit = (m[2] ?? 's').toLowerCase()
  const factor = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000

  return n * factor
}

/**
 * When EXPIRING starts: five minutes before expiry, or a fifth of the
 * lifetime for shorter caches (one minute for a 5m cache).
 */
export function expiringThreshold(ttl: string | undefined): number {
  const life = ttlToMs(ttl)
  if (life === undefined) return 5 * 60_000

  return Math.min(5 * 60_000, Math.round(life * 0.2))
}

export function cacheView(snapshot: UsageSnapshot | null, now: number): CacheView {
  const cache = snapshot?.cache
  if (!cache) return { state: 'unknown' }
  const base = {
    ttl: cache.ttl,
    ...(cache.missCause ? { missCause: cache.missCause } : {}),
  }
  if (cache.expiresAt === undefined) {
    // The engine says nothing is cached (or it is cold): no countdown to show.
    return { ...base, state: cache.isWarm ? 'unknown' : 'cold' }
  }
  const remaining = cache.expiresAt - now
  if (!cache.isWarm || remaining <= 0) return { ...base, state: 'cold' }
  const state = remaining < expiringThreshold(cache.ttl) ? 'expiring' : 'warm'

  return { ...base, state, remaining }
}

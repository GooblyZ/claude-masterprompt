// Native metrics: turns the engine's SessionUsage into the bar's snapshot.
// Every figure comes from Claude Code itself. Nothing here estimates usage
// from token counts, and nothing here calls a model.

/**
 * The fields read from `$.session.usage()` / `session.measure`. Typed loosely
 * on purpose: older engines (2.1.325) report no `promptCache`, and the bar
 * then shows the cache as UNKNOWN instead of failing.
 */
export type UsageLike = {
  context?: {
    tokens?: number
    window?: number
    percent?: number
    /** Measured against the auto-compact window, as /context shows it. */
    breakdown?: { totalTokens?: number; rawMaxTokens?: number; percentage?: number }
  }
  rateLimits?: readonly SessionRateLimit[]
  promptCache?: {
    isWarm?: boolean
    expiresAt?: number
    ttl?: string
    lastMissCauses?: readonly string[]
  }
}

type SessionRateLimit = { kind: string; percentUsed: number; resetsAt?: string }

import type { LimitReading, UsageSnapshot } from '../../types'

function finite(n: unknown): number | undefined {
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

function parseTime(iso: string | undefined): number | undefined {
  if (typeof iso !== 'string' || iso === '') return undefined
  const t = Date.parse(iso)

  return Number.isFinite(t) ? t : undefined
}

function readLimit(
  limits: readonly SessionRateLimit[] | undefined,
  kind: string,
): LimitReading | null {
  const found = (limits ?? []).find(l => l && l.kind === kind)
  const percentUsed = finite(found?.percentUsed)
  if (!found || percentUsed === undefined) return null
  const resetsAt = parseTime(found.resetsAt)

  return resetsAt === undefined ? { percentUsed } : { percentUsed, resetsAt }
}

/**
 * The context figures against the auto-compact window, which can be smaller
 * than the model's. Before the first response they stay absent, and without a
 * complete breakdown the model-window figures are used unmixed.
 */
function contextFrom(usage: UsageLike | null | undefined): UsageLike['context'] {
  const ctx = usage?.context
  const tokens = finite(ctx?.breakdown?.totalTokens)
  const window = finite(ctx?.breakdown?.rawMaxTokens)
  const percent = finite(ctx?.breakdown?.percentage)
  if (!ctx || tokens === undefined || percent === undefined || window === undefined || window <= 0) return ctx

  return finite(ctx.percent) === undefined ? { window } : { tokens, window, percent }
}

/** Copies what the engine reported; a figure it does not have stays absent. */
export function snapshotFrom(
  usage: UsageLike | null | undefined,
  readAt: number,
): UsageSnapshot {
  const ctx = contextFrom(usage)
  const window = finite(ctx?.window)
  const context =
    ctx && window !== undefined && window > 0
      ? {
          window,
          ...(finite(ctx.percent) !== undefined ? { percent: finite(ctx.percent) } : {}),
          ...(finite(ctx.tokens) !== undefined ? { tokens: finite(ctx.tokens) } : {}),
        }
      : null
  const pc = usage?.promptCache
  const cache = pc
    ? {
        isWarm: pc.isWarm === true,
        ttl: typeof pc.ttl === 'string' ? pc.ttl : '5m',
        ...(finite(pc.expiresAt) !== undefined ? { expiresAt: finite(pc.expiresAt) } : {}),
        ...(pc.lastMissCauses?.[0] ? { missCause: String(pc.lastMissCauses[0]) } : {}),
      }
    : null

  return {
    readAt,
    context,
    fiveHour: readLimit(usage?.rateLimits, 'five_hour'),
    sevenDay: readLimit(usage?.rateLimits, 'seven_day'),
    cache,
  }
}

export type LimitView =
  | { kind: 'value'; percent: number; resetIn?: number }
  | { kind: 'waiting' }
  /** The window's reset time has passed: the old figure no longer applies. */
  | { kind: 'stale' }

/** How a rate-limit window should be shown at `now`. */
export function limitView(reading: LimitReading | null, now: number): LimitView {
  if (!reading) return { kind: 'waiting' }
  if (reading.resetsAt !== undefined && reading.resetsAt <= now) {
    return { kind: 'stale' }
  }

  return reading.resetsAt === undefined
    ? { kind: 'value', percent: reading.percentUsed }
    : { kind: 'value', percent: reading.percentUsed, resetIn: reading.resetsAt - now }
}

export type ContextView =
  | { kind: 'value'; percent: number; tokens?: number; window: number }
  | { kind: 'waiting'; window?: number }

export function contextView(snapshot: UsageSnapshot | null): ContextView {
  const ctx = snapshot?.context
  if (!ctx) return { kind: 'waiting' }
  if (ctx.percent === undefined) return { kind: 'waiting', window: ctx.window }

  return ctx.tokens === undefined
    ? { kind: 'value', percent: ctx.percent, window: ctx.window }
    : { kind: 'value', percent: ctx.percent, tokens: ctx.tokens, window: ctx.window }
}

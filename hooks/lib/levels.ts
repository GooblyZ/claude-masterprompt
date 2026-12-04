// Usage thresholds and formatting: pure functions, no `$`.

export type Level = 'ok' | 'notice' | 'high' | 'critical' | 'none'

/** 0-49 green, 50-74 yellow, 75-89 orange, 90+ red. Percent is usage consumed. */
export function levelOf(percent: number | undefined | null): Level {
  if (percent === undefined || percent === null || !Number.isFinite(percent)) {
    return 'none'
  }
  if (percent >= 90) return 'critical'
  if (percent >= 75) return 'high'
  if (percent >= 50) return 'notice'

  return 'ok'
}

/** Theme keys, so text follows the person's light or dark theme. */
export const THEME_COLOR: Record<Level, string> = {
  ok: 'success',
  notice: 'warning',
  high: 'claude',
  critical: 'error',
  none: 'inactive',
}

/** Mid-tone hex values readable on light and dark backgrounds (SVG cannot use theme keys). */
export const HEX_COLOR: Record<Level, string> = {
  ok: '#2ea043',
  notice: '#d4a72c',
  high: '#e0823d',
  critical: '#e5534b',
  none: '#8b8b8b',
}

/** Whole percent for display, clamped to 0..999. */
export function formatPercent(percent: number | undefined | null): string {
  if (percent === undefined || percent === null || !Number.isFinite(percent)) {
    return '--'
  }

  return `${Math.max(0, Math.min(999, Math.round(percent)))}%`
}

/** Compact token count: 950, 12k, 1.2M. */
export function formatTokens(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '?'
  if (n >= 1_000_000) {
    const m = n / 1_000_000

    return `${m >= 10 ? Math.round(m) : Math.round(m * 10) / 10}M`
  }
  if (n >= 1000) return `${Math.round(n / 1000)}k`

  return String(Math.round(n))
}

/** A reset countdown: 3d4h, 2h14m, 9m, <1m. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'now'
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return '<1m'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return hours > 0 ? `${days}d${hours}h` : `${days}d`
  if (hours > 0) return mins > 0 ? `${hours}h${mins}m` : `${hours}h`

  return `${mins}m`
}

/** A live clock: MM:SS, or H:MM:SS past an hour. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')

  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

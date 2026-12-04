// The control bar: three usage rings, the cache monitor, and Master Prompt.
// Pure drawing: reads a view model, never writes state while drawing.

import type { EnhanceState, UsageSnapshot } from '../../types'
import { cacheView, type CacheView } from '../lib/cache'
import {
  formatClock,
  formatDuration,
  formatPercent,
  formatTokens,
  HEX_COLOR,
  levelOf,
  THEME_COLOR,
  type Level,
} from '../lib/levels'
import { contextView, limitView, type LimitView } from '../lib/metrics'
import { dotSvg, ringGlyph, ringSvg } from './ring'

export type BarActions = {
  master: () => Promise<unknown> | void
  cancel: () => Promise<unknown> | void
  undo: () => Promise<unknown> | void
  redo: () => Promise<unknown> | void
  dismiss: () => Promise<unknown> | void
  replace: () => Promise<unknown> | void
  copy: (surface: string) => Promise<unknown> | void
}

export type BarModel = {
  usage: UsageSnapshot | null
  enhance: EnhanceState
  now: number
  hasDraft: boolean | null
  columns: number
}

type Tier = 'wide' | 'medium' | 'narrow'

/** 2.4s, or 12s past ten seconds. */
export function formatSeconds(ms: number): string {
  const sec = Math.max(0, ms) / 1000

  return sec < 10 ? `${sec.toFixed(1)}s` : `${Math.round(sec)}s`
}

export function tierFor(columns: number): Tier {
  if (columns >= 100) return 'wide'
  if (columns >= 66) return 'medium'

  return 'narrow'
}

const CACHE_LEVEL: Record<CacheView['state'], Level> = {
  warm: 'ok',
  expiring: 'high',
  cold: 'none',
  unknown: 'none',
}

const CACHE_WORD: Record<CacheView['state'], string> = {
  warm: 'WARM',
  expiring: 'EXPIRING',
  cold: 'COLD',
  unknown: 'UNKNOWN',
}

/** The words of one indicator, separate from how it is drawn (and tested). */
export type Indicator = {
  key: string
  label: string
  percent?: number
  value: string
  detail?: string
  level: Level
}

function limitIndicator(key: string, label: string, view: LimitView, tier: Tier): Indicator {
  if (view.kind === 'waiting') {
    return { key, label, value: '--', detail: tier === 'narrow' ? undefined : 'waiting', level: 'none' }
  }
  if (view.kind === 'stale') {
    return { key, label, value: '--', detail: tier === 'narrow' ? undefined : 'reset', level: 'none' }
  }
  const level = levelOf(view.percent)

  return {
    key,
    label,
    percent: view.percent,
    value: formatPercent(view.percent),
    detail: view.resetIn !== undefined && tier !== 'narrow' ? formatDuration(view.resetIn) : undefined,
    level,
  }
}

export function indicators(model: BarModel): Indicator[] {
  const tier = tierFor(model.columns)
  const ctx = contextView(model.usage)
  const ctxLabel = tier === 'wide' ? 'Context' : 'CTX'
  const context: Indicator =
    ctx.kind === 'value'
      ? {
          key: 'ctx',
          label: ctxLabel,
          percent: ctx.percent,
          value: formatPercent(ctx.percent),
          detail:
            tier === 'wide' && ctx.tokens !== undefined
              ? `${formatTokens(ctx.tokens)}/${formatTokens(ctx.window)}`
              : undefined,
          level: levelOf(ctx.percent),
        }
      : { key: 'ctx', label: ctxLabel, value: '--', detail: tier === 'narrow' ? undefined : 'waiting', level: 'none' }

  return [
    context,
    limitIndicator('5h', tier === 'wide' ? '5-hour' : '5H', limitView(model.usage?.fiveHour ?? null, model.now), tier),
    limitIndicator('7d', tier === 'wide' ? '7-day' : '7D', limitView(model.usage?.sevenDay ?? null, model.now), tier),
  ]
}

export type CacheText = { word: string; clock?: string; level: Level; hint?: string }

export function cacheText(model: BarModel): CacheText {
  const view = cacheView(model.usage, model.now)
  const tier = tierFor(model.columns)

  return {
    word: tier === 'narrow' ? CACHE_WORD[view.state].slice(0, 4) : CACHE_WORD[view.state],
    clock: view.remaining !== undefined ? formatClock(view.remaining) : undefined,
    level: CACHE_LEVEL[view.state],
    hint: view.state === 'cold' && view.missCause && tier === 'wide' ? view.missCause.replace(/_/g, ' ') : undefined,
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Table = any

function Ring(T: Table, svg: boolean, ind: Indicator) {
  const { Svg, Text } = T

  return svg ? (
    <Svg source={ringSvg(ind.percent, ind.level)} alt={`${ind.label} ${ind.value}`} width={16} height={16} />
  ) : (
    <Text color={THEME_COLOR[ind.level]}>{ringGlyph(ind.percent)}</Text>
  )
}

function IndicatorView(T: Table, svg: boolean, ind: Indicator) {
  const { Box, Text } = T

  return (
    <Box key={`ind-${ind.key}`} flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
      {Ring(T, svg, ind)}
      <Text dimColor>{ind.label}</Text>
      <Text color={THEME_COLOR[ind.level]} bold={ind.level !== 'none'}>
        {ind.value}
      </Text>
      {ind.detail !== undefined && <Text dimColor>{ind.detail}</Text>}
    </Box>
  )
}

function CacheViewNode(T: Table, svg: boolean, cache: CacheText) {
  const { Box, Svg, Text } = T

  return (
    <Box key="ind-cache" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
      {svg ? (
        <Svg source={dotSvg(HEX_COLOR[cache.level])} alt={`Prompt cache ${cache.word}`} width={10} height={10} />
      ) : (
        <Text color={THEME_COLOR[cache.level]}>●</Text>
      )}
      <Text color={THEME_COLOR[cache.level]} bold={cache.level !== 'none'}>
        {cache.word}
      </Text>
      {cache.clock !== undefined && <Text color={THEME_COLOR[cache.level]}>{cache.clock}</Text>}
      {cache.hint !== undefined && <Text dimColor>{cache.hint}</Text>}
    </Box>
  )
}

function Controls(T: Table, model: BarModel, actions: BarActions) {
  const { Box, Button, Text } = T
  const tier = tierFor(model.columns)
  const s = model.enhance
  const label = tier === 'narrow' ? '✦ Master' : '✦ Master Prompt'

  const took = s.elapsedMs !== undefined && tier !== 'narrow' ? ` in ${formatSeconds(s.elapsedMs)}` : ''

  if (s.phase === 'running') {
    const progress = s.progress !== undefined && s.progress > 0 && tier !== 'narrow' ? ` ${s.progress} chars` : ''

    return (
      <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
        <Text color="claude">✦ Rewriting…{progress}</Text>
        <Button key="ccb-cancel" label="Cancel" hotkey="c" onPress={() => actions.cancel()} />
      </Box>
    )
  }
  if (s.phase === 'review') {
    return (
      <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
        <Text color="success">✦ {tier === 'narrow' ? 'Done' : `Rewritten${took}: review and send`}</Text>
        <Button key="ccb-undo" label="Undo" hotkey="u" onPress={() => actions.undo()} />
        <Button key="ccb-keep" label="Keep" hotkey="k" role="dismiss" onPress={() => actions.dismiss()} />
      </Box>
    )
  }
  if (s.phase === 'undone') {
    return (
      <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
        <Text dimColor>{tier === 'narrow' ? 'Original' : 'Original restored'}</Text>
        <Button key="ccb-redo" label="Redo" hotkey="y" onPress={() => actions.redo()} />
        <Button key="ccb-keep-original" label="Keep" hotkey="k" role="dismiss" onPress={() => actions.dismiss()} />
      </Box>
    )
  }
  if (s.phase === 'conflict') {
    return (
      <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
        <Text color="warning">{tier === 'narrow' ? 'Draft edited' : 'You edited the draft meanwhile'}</Text>
        <Button key="ccb-replace" label="Use rewrite" hotkey="r" onPress={() => actions.replace()} />
        <Button key="ccb-mine" label="Keep mine" hotkey="k" role="dismiss" onPress={() => actions.dismiss()} />
      </Box>
    )
  }
  if (s.phase === 'fallback') {
    return (
      <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
        <Text color="warning">{tier === 'narrow' ? 'Ready' : 'Rewrite ready: the box could not take it'}</Text>
        <Button key="ccb-copy" label="Copy" hotkey="y" variant="primary" onPress={(press: { surface: string }) => actions.copy(press.surface)} />
        <Button key="ccb-close" label="Close" hotkey="k" role="dismiss" onPress={() => actions.dismiss()} />
      </Box>
    )
  }
  if (s.phase === 'error') {
    return (
      <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={1}>
        <Text color="error" wrap="truncate-end">{s.message ?? 'Rewrite failed'}</Text>
        <Button key="ccb-retry" label="Retry" hotkey="m" onPress={() => actions.master()} />
        <Button key="ccb-ok" label="OK" hotkey="k" role="dismiss" onPress={() => actions.dismiss()} />
      </Box>
    )
  }
  if (model.hasDraft === false) {
    // Disabled: an empty draft has nothing to rewrite.
    return (
      <Box key="controls" flexDirection="row" alignItems="center" flexShrink={0}>
        <Text dimColor>{label}</Text>
      </Box>
    )
  }

  return (
    <Box key="controls" flexDirection="row" alignItems="center" columnGap={1} flexShrink={0}>
      {s.message !== undefined && <Text dimColor>{s.message}</Text>}
      <Button key="ccb-master" label={label} hotkey="m" variant="primary" onPress={() => actions.master()} />
    </Box>
  )
}

export function drawBar(T: Table, surface: string, model: BarModel, actions: BarActions) {
  const { Box } = T
  const svg = surface !== 'terminal' && typeof T.Svg === 'function'
  const tier = tierFor(model.columns)
  const gap = tier === 'narrow' ? 1 : 2

  return (
    <Box key="ccb" flexDirection="row" flexWrap="wrap" alignItems="center" justifyContent="space-between" columnGap={gap} width="100%">
      <Box key="ccb-meters" flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={gap}>
        {indicators(model).map(ind => IndicatorView(T, svg, ind))}
        {CacheViewNode(T, svg, cacheText(model))}
      </Box>
      {/* Grows to fill the rest of its line and right-aligns its content, so the
          controls stay on the right even when a wide state (Rewritten + Undo/Keep)
          wraps them onto a line of their own. */}
      <Box key="ccb-controls" flexDirection="row" flexGrow={1} flexShrink={1} justifyContent="flex-end">
        {Controls(T, model, actions)}
      </Box>
    </Box>
  )
}

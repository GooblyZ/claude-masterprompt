// Claude Control Bar: wiring. Metrics come from the engine's own figures
// (session.measure / $.session.usage, both free and local). The only model
// call is an explicit Master Prompt press.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import { cacheView } from './lib/cache'
import { modelFrom } from './lib/config'
import { enhance, formatContext, isTrivial, type CompleteFn, type ContextMessage } from './lib/enhancer'
import { snapshotFrom, type UsageLike } from './lib/metrics'
import type { EnhanceState, UsageSnapshot } from '../types'
import { drawBar, type BarActions } from './ui/bar'

type Engine = EngineInterface

// Session-scoped values the bar draws from. `$.state` is per session; this
// mod writes nothing to disk and never persists a draft.
const IDLE: EnhanceState = { phase: 'idle' }
const usageAtom = atom({ plugin: 'prompt-control-bar', key: 'usage' } as const, null as UsageSnapshot | null, {
  shape: 'usage-1',
})
const enhanceAtom = atom({ plugin: 'prompt-control-bar', key: 'enhance' } as const, IDLE, { shape: 'enhance-2' })
/** The time the countdowns were last drawn for; ticked by one timer. */
const nowAtom = atom({ plugin: 'prompt-control-bar', key: 'now' } as const, 0)
/** Whether the prompt box holds text: null until the bar has seen an edit. */
const hasDraftAtom = atom({ plugin: 'prompt-control-bar', key: 'hasDraft' } as const, null as boolean | null)

// Handles of this load. A reload runs `register` again in a fresh module,
// where the old copy's `every` timers stop and `after` timers end with it.
let model = 'sonnet'
let ticker: Timer | undefined
let messageTimer: Timer | undefined
let controller: AbortController | undefined
let lastHasDraft: boolean | null = null
/** Synchronous copy of the Master Prompt state, for the 50 ms key hook. */
let mirror: EnhanceState = IDLE

// ------------------------------------------------------------------ metrics

/**
 * Only a breakdown carries the auto-compact window; `summary` is counted
 * locally and sends no request. `session.measure` never includes one.
 */
async function refreshUsage($: Engine, measured?: UsageLike) {
  const full = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
  const base: UsageLike = measured ?? full ?? (await $.session.usage())
  const usage = full?.context.breakdown ? { ...base, context: full.context } : base
  const now = await $.clock.now()
  await update($, usageAtom, () => snapshotFrom(usage, now))
}

/** One timer: every second while a cache countdown runs, else every 30s. */
async function arm($: Engine) {
  ticker?.cancel()
  const now = await $.clock.now()
  await update($, nowAtom, () => now)
  const usage = await read($, usageAtom)
  const cache = cacheView(usage, now)
  const counting = cache.state === 'warm' || cache.state === 'expiring'
  const delay = counting ? 1000 - (now % 1000) || 1000 : 30_000
  const expiresAt = usage?.cache?.expiresAt
  ticker = $.clock.after(delay, () => {
    void onTick($, counting, expiresAt).catch(() => undefined)
  })
}

async function onTick($: Engine, counting: boolean, expiresAt: number | undefined) {
  const at = await $.clock.now()
  // The countdown just ran out: ask the engine (a local read, no request) what it says now.
  if (counting && expiresAt !== undefined && at >= expiresAt) await refreshUsage($)
  await arm($)
}

// -------------------------------------------------------------- draft state

async function noteDraft($: Engine, text: string) {
  const has = text.trim() !== ''
  if (has === lastHasDraft) return
  lastHasDraft = has
  await update($, hasDraftAtom, () => has)
}

// ------------------------------------------------------------ Master Prompt

/**
 * Every write of the Master Prompt state goes through here, so `mirror` holds
 * the latest value synchronously: the per-keystroke edit hooks read it
 * instead of awaiting `$.state`.
 */
async function setEnhance($: Engine, fn: (s: EnhanceState) => EnhanceState) {
  await update($, enhanceAtom, s => {
    const nextState = fn(s)
    mirror = nextState

    return nextState
  })
}

async function flash($: Engine, message: string) {
  await setEnhance($, () => ({ phase: 'idle', message }))
  messageTimer?.cancel()
  messageTimer = $.clock.after(4000, () => {
    void setEnhance($, s => (s.phase === 'idle' && s.message === message ? IDLE : s)).catch(() => undefined)
  })
}

async function place($: Engine, text: string, original: string, elapsedMs?: number) {
  const filled = await $.prompt.fill({ text, mode: 'replace' })
  // Desktop or an open dialog may refuse the write: offer a copy instead. Never typed, never sent.
  const phase = filled.isFilled ? ('review' as const) : ('fallback' as const)
  await setEnhance($, () => ({ phase, original, improved: text, ...(elapsedMs !== undefined ? { elapsedMs } : {}) }))
}

/** The recent chat, trimmed: background for the rewrite (never the whole history). */
async function gatherContext($: Engine): Promise<string> {
  try {
    const rows = await $.session.messages({ last: 16 })
    if (!Array.isArray(rows)) return ''
    const messages: ContextMessage[] = rows.map(r => ({
      role: r.role,
      text: r.text ?? '',
      tools: (r.toolUses ?? []).map(t => String(t.tool)),
    }))

    return formatContext(messages)
  } catch {
    return ''
  }
}

/** Streams when the engine can (live progress on the band), else one call. */
function completeWith($: Engine, signal: AbortSignal): CompleteFn {
  return async req => {
    // Streamed, so the bar can show progress while the model writes. Engines
    // older than the streaming API (the 2.1.325 CLI) throw here: plain call.
    let stream: ReturnType<Engine['model']['stream']> | undefined
    try {
      stream = $.model.stream(req, { signal })
    } catch {
      stream = undefined
    }
    let r: Awaited<ReturnType<Engine['model']['complete']>>
    if (stream) {
      let chars = 0
      let shownAt = 0
      for await (const piece of stream) {
        chars += piece.text.length
        const now = await $.clock.now()
        if (now - shownAt >= 250) {
          shownAt = now
          const count = chars
          await setEnhance($, s => (s.phase === 'running' ? { ...s, progress: count } : s))
        }
      }
      r = await stream.result
    } else {
      r = await $.model.complete(req, { signal })
    }
    if (r.isAnswered) return { isAnswered: true, text: r.text }

    return { isAnswered: false, reason: r.reason, status: 'status' in r ? r.status : undefined }
  }
}

async function runMaster($: Engine) {
  const { text: draft } = await $.prompt.read()
  if (draft.trim() === '') {
    await noteDraft($, '')
    await flash($, 'Type a prompt first')

    return
  }
  if (isTrivial(draft)) {
    // ".", "?", "1": nothing to improve, so no model call and no wait.
    await flash($, 'Nothing to improve')

    return
  }
  let claimed = false
  await setEnhance($, s => {
    claimed = s.phase !== 'running'

    return claimed ? { phase: 'running', original: draft } : s
  })
  if (!claimed) return // one rewrite at a time
  messageTimer?.cancel()
  const mine = new AbortController()
  controller = mine
  const startedAt = await $.clock.now()
  const context = await gatherContext($)
  const outcome = await enhance(draft, model, completeWith($, mine.signal), context).catch(() => ({
    ok: false as const,
    reason: 'failed' as const,
    message: 'Rewrite failed. Your draft is unchanged.',
  }))
  if (controller !== mine) return // cancelled, or the session moved on
  controller = undefined
  const elapsedMs = (await $.clock.now()) - startedAt
  if (!outcome.ok) {
    if (outcome.reason === 'failed') {
      await setEnhance($, () => ({ phase: 'error', original: draft, message: outcome.message }))
    } else {
      await flash($, outcome.message)
    }

    return
  }
  const { text: current } = await $.prompt.read()
  if (current !== draft) {
    // The person typed meanwhile: never overwrite without asking.
    await setEnhance($, () => ({ phase: 'conflict', original: draft, improved: outcome.text, elapsedMs }))

    return
  }
  await place($, outcome.text, draft, elapsedMs)
}

async function cancelMaster($: Engine) {
  controller?.abort()
  controller = undefined
  await flash($, 'Cancelled: draft unchanged')
}

/** Back to the draft as it was before the rewrite; redo stays available. */
async function undoMaster($: Engine) {
  const s = await read($, enhanceAtom)
  if (s.original === undefined) return
  const filled = await $.prompt.fill({ text: s.original, mode: 'replace' })
  if (filled.isFilled) {
    await setEnhance($, x => ({ ...x, phase: 'undone' }))
  } else {
    await setEnhance($, x => ({ ...x, phase: 'fallback', improved: s.original }))
  }
}

/** Forward to the rewrite again after an undo. */
async function redoMaster($: Engine) {
  const s = await read($, enhanceAtom)
  if (s.improved === undefined) return
  const filled = await $.prompt.fill({ text: s.improved, mode: 'replace' })
  if (filled.isFilled) await setEnhance($, x => ({ ...x, phase: 'review' }))
}

/**
 * Keeps the history in step when the box changes by other means: the editor's
 * own undo and redo (Ctrl+Z / Ctrl+Y in Desktop, ctrl+- in the terminal), or
 * the person editing the rewrite, which ends the undo/redo pair.
 */
async function syncHistory($: Engine, text: string) {
  const s = mirror
  if (s.phase !== 'review' && s.phase !== 'undone') return
  if (s.original === undefined || s.improved === undefined) return
  if (text === s.improved && s.phase !== 'review') {
    await setEnhance($, x => ({ ...x, phase: 'review' }))
  } else if (text === s.original && s.phase !== 'undone') {
    await setEnhance($, x => ({ ...x, phase: 'undone' }))
  }
}

async function replaceWithRewrite($: Engine) {
  const s = await read($, enhanceAtom)
  if (s.improved === undefined) return
  // Undo then returns the person's latest edits, not the older draft.
  const { text: current } = await $.prompt.read()
  await place($, s.improved, current, s.elapsedMs)
}

async function dismiss($: Engine) {
  await setEnhance($, () => IDLE)
}

async function copyRewrite($: Engine, surface: string) {
  const s = await read($, enhanceAtom)
  if (s.improved === undefined) return
  const r = await $.ui.copy({ text: s.improved, surface: surface as never })
  $.ui.toast(r.isCopied ? 'Rewritten prompt copied' : 'Copy failed: select the text manually')
}

function actionsFor($: Engine): BarActions {
  return {
    master: () => runMaster($),
    cancel: () => cancelMaster($),
    undo: () => undoMaster($),
    redo: () => redoMaster($),
    replace: () => replaceWithRewrite($),
    dismiss: () => dismiss($),
    copy: surface => copyRewrite($, surface),
  }
}

// ------------------------------------------------------------------ hooks

export const register: Register = (on, options) => {
  model = modelFrom(options)

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // A reload mid-rewrite leaves a stale "running": the call died with the old copy.
    await setEnhance($, s => (s.phase === 'running' ? IDLE : s))
    await refreshUsage($).catch(() => undefined)
    await arm($).catch(() => undefined)

    return result
  })

  on('session.measure', async ($, e, next) => {
    await refreshUsage($, e)
    await arm($).catch(() => undefined)

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    ticker?.cancel()
    messageTimer?.cancel()
    controller?.abort()
    controller = undefined
    // /clear starts a new conversation: forget the draft memory and the old figures.
    await setEnhance($, () => IDLE).catch(() => undefined)
    if (e.reason === 'clear') await update($, usageAtom, () => null).catch(() => undefined)

    return next(e)
  })

  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)
    void noteDraft($, box.text).catch(() => undefined)
    void syncHistory($, box.text).catch(() => undefined)

    return box
  })

  on('prompt.change', ($, e, next) => {
    void noteDraft($, e.text).catch(() => undefined)
    void syncHistory($, e.text).catch(() => undefined)

    return next(e)
  })

  // Terminal keys at the prompt (needs Claude Code 2.1.333+): Ctrl+Y redoes a
  // rewrite after Undo, and the editor's undo key (ctrl+-, `chat:undo`)
  // restores the original while a rewrite is under review. Ctrl+Z never
  // reaches a mod in the terminal. In Desktop the editor's own Ctrl+Z / Ctrl+Y
  // work and syncHistory keeps the bar in step.
  on('ui.key', { component: 'Prompt' }, ($, e, next) => {
    const s = mirror
    if (e.ctrl && !e.shift && !e.meta && e.key.toLowerCase() === 'y' && s.phase === 'undone') {
      void redoMaster($).catch(() => undefined)

      return {}
    }
    if (e.action === 'chat:undo' && s.phase === 'review') {
      void undoMaster($).catch(() => undefined)

      return {}
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', ($, e, next) => {
    // Sent: drop the remembered original. Never blocks or alters the prompt.
    void setEnhance($, s => (s.phase === 'running' ? s : IDLE)).catch(() => undefined)
    void noteDraft($, '').catch(() => undefined)

    return next(e)
  }).catch(($, e, next) => next(e)) // a failure here must never hold up a prompt

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const usage = await read($, usageAtom)
    const enhanceState = await read($, enhanceAtom)
    const hasDraft = await read($, hasDraftAtom)
    await read($, nowAtom) // subscribes the band to the ticker
    const now = await $.clock.now()

    return drawBar(
      $.ui.resolve(e),
      e.surface,
      { usage, enhance: enhanceState, hasDraft, now, columns: e.props.bodyColumns },
      actionsFor($),
    )
  })
}

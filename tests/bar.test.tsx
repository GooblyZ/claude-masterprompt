// The mod through the engine: band drawing on each surface, the Master
// Prompt flow with a mocked model, and zero model calls from monitoring.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const T0 = Date.parse('2026-12-03T12:00:00Z')

const USAGE = {
  startedAt: T0 - 60_000,
  context: { tokens: 68_000, window: 200_000, percent: 34 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 52, resetsAt: new Date(T0 + 134 * 60_000).toISOString() },
    { kind: 'seven_day', percentUsed: 91, resetsAt: new Date(T0 + 76 * 3_600_000).toISOString() },
  ],
  promptCache: { isWarm: true, expiresAt: T0 + 300_000, ttl: '5m' as const },
}

const BAND = {
  plugin: 'prompt-control-bar',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

type Harness = {
  draft: string
  fills: string[]
  modelCalls: number
  prompts: string[]
  models: string[]
  /** What the mocked model answers; may also edit `draft` to simulate typing. */
  reply: (h: Harness) => Promise<{ isAnswered: boolean; text?: string; reason?: string; status?: number }>
  usage: unknown
  fillRefused: boolean
  /** Recent chat the mod may read as background for the rewrite. */
  messages: { role: 'user' | 'assistant'; text: string; toolUses: { tool: string }[] }[]
}

function engine(on: On, init: Partial<Harness> = {}) {
  const h: Harness = {
    draft: '',
    fills: [],
    modelCalls: 0,
    prompts: [],
    models: [],
    reply: async () => ({ isAnswered: true, text: '<improved_prompt>Improved prompt.</improved_prompt>' }),
    usage: USAGE,
    fillRefused: false,
    messages: [],
    ...init,
  }
  const clock = mock.clock(on, { now: T0 })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.usage', () => ({ value: h.usage as never }))
  on('prompt.read', () => ({ value: { text: h.draft, cursor: h.draft.length } }))
  on('prompt.fill', (_, e) => {
    if (h.fillRefused) return { isFilled: false, text: h.draft, cursor: 0 } as never
    h.draft = e.text
    h.fills.push(e.text)

    return { isFilled: true, text: h.draft, cursor: h.draft.length } as never
  })
  on('prompt.submit', () => ({ drop: 'test' }) as never)
  on('model.complete', async (_, e) => {
    h.modelCalls += 1
    h.prompts.push(e.prompt)
    h.models.push(e.model)
    const r = await h.reply(h)
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

    return {
      value: (r.isAnswered
        ? { isAnswered: true, text: r.text ?? '', usage, model: e.model }
        : { isAnswered: false, reason: r.reason, status: r.status, usage }) as never,
    }
  })
  on('prompt.change', (_, e) => e as never)
  on('session.messages', () => ({ value: h.messages as never }))
  on('ui.copy', () => ({ value: { isCopied: true } as never }))
  on('ui.toast', () => ({ value: undefined as never }))

  return { h, clock }
}

async function start($: Engine) {
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true } as never)
}

const textOf = async (ui: { findAll: (q: object) => Promise<{ text: string }[]> }) =>
  (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' ')

test('the band draws real figures and the cache countdown, terminal and desktop', async ($, on) => {
  const { clock } = engine(on, { draft: 'hello' })
  await start($)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface } as never)
    const all = await textOf(ui as never)
    expect(all).toContain('34%')
    expect(all).toContain('68k/200k')
    expect(all).toContain('52%')
    expect(all).toContain('2h14m')
    expect(all).toContain('91%')
    expect(all).toContain('3d4h')
    expect(all).toContain('WARM')
    expect(all).toContain('05:00')
    expect(await ui.find({ type: 'Button', key: 'ccb-master' })).toBeDefined()
    if (surface === 'desktop') {
      expect((await ui.findAll({ type: 'Svg' })).length).toBe(4)
    } else {
      expect(all).toContain('◔') // 34% context ring in the terminal
      expect(all).toContain('● 7-day') // 91% weekly ring is full
    }
    await ui.unmount()
  }
  // The countdown keeps running while idle, without any model call.
  await clock.advance(61_000)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  expect(await textOf(ui as never)).toContain('03:59')
  await clock.advance(60_000) // 01:59 left on a 5m cache: still warm
  expect(await textOf(ui as never)).toContain('WARM')
  await clock.advance(70_000) // 01:49 left: still warm
  await clock.advance(60_000) // 00:49 left: expiring
  expect(await textOf(ui as never)).toContain('EXPIRING')
  await clock.advance(60_000) // past expiry: cold, countdown gone
  const cold = await textOf(ui as never)
  expect(cold).toContain('COLD')
  expect(cold).not.toContain(':')
  await ui.unmount()
})

test('waiting states, never a misleading 0%', async ($, on) => {
  engine(on, { usage: { startedAt: T0, context: { window: 200_000 }, rateLimits: [] } })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  const all = await textOf(ui as never)
  expect(all).not.toContain('0%')
  expect(all).toContain('waiting')
  expect(all).toContain('UNKNOWN')
  await ui.unmount()
})

test('narrow layouts drop details but keep every indicator', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, bodyColumns: 44 } } as never)
  const all = await textOf(ui as never)
  expect(all).toContain('34%')
  expect(all).not.toContain('68k/200k')
  expect((await ui.find({ type: 'Button', key: 'ccb-master' }))?.text).toContain('Master')
  await ui.unmount()
})

test('Master Prompt rewrites the draft, never submits, and Undo restores it', async ($, on) => {
  const draft = 'תקן את הבאג בהתחברות and add tests'
  const { h } = engine(on, {
    draft,
    reply: async () => ({ isAnswered: true, text: '<improved_prompt>תקן את באג ההתחברות. Add tests and verify.</improved_prompt>' }),
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.modelCalls).toBe(1)
  expect(h.models).toEqual(['sonnet'])
  expect(h.prompts[0]).toContain(draft)
  expect(h.draft).toBe('תקן את באג ההתחברות. Add tests and verify.')
  expect(await textOf(ui as never)).toContain('Rewritten')
  await ui.press({ key: 'ccb-undo' } as never)
  expect(h.draft).toBe(draft)
  expect(h.modelCalls).toBe(1)
  await ui.unmount()
})

test('the configured model is used', { options: { model: 'haiku' } }, async ($, on) => {
  const { h } = engine(on, { draft: 'x' })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.models).toEqual(['haiku'])
  await ui.unmount()
})

test('edits made while rewriting are never overwritten without asking', async ($, on) => {
  const { h } = engine(on, {
    draft: 'first draft',
    reply: async hh => {
      hh.draft = 'first draft, plus what I typed meanwhile'

      return { isAnswered: true, text: 'Rewritten.' }
    },
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.fills).toEqual([])
  expect(h.draft).toBe('first draft, plus what I typed meanwhile')
  expect(await ui.find({ type: 'Button', key: 'ccb-replace' })).toBeDefined()
  await ui.press({ key: 'ccb-replace' } as never)
  expect(h.draft).toBe('Rewritten.')
  // Undo returns the latest edits, not the older draft.
  await ui.press({ key: 'ccb-undo' } as never)
  expect(h.draft).toBe('first draft, plus what I typed meanwhile')
  await ui.unmount()
})

test('keep mine discards the rewrite', async ($, on) => {
  const { h } = engine(on, {
    draft: 'a',
    reply: async hh => {
      hh.draft = 'ab'

      return { isAnswered: true, text: 'Rewritten.' }
    },
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  await ui.press({ key: 'ccb-mine' } as never)
  expect(h.draft).toBe('ab')
  expect(await ui.find({ type: 'Button', key: 'ccb-master' })).toBeDefined()
  await ui.unmount()
})

test('a model error keeps the draft and offers retry', async ($, on) => {
  const { h } = engine(on, { draft: 'keep me', reply: async () => ({ isAnswered: false, reason: 'api-error', status: 529 }) })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.draft).toBe('keep me')
  expect(h.fills).toEqual([])
  expect(await textOf(ui as never)).toContain('HTTP 529')
  expect(await ui.find({ type: 'Button', key: 'ccb-retry' })).toBeDefined()
  await ui.unmount()
})

test('an empty draft makes no model call', async ($, on) => {
  const { h } = engine(on, { draft: '   ' })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.modelCalls).toBe(0)
  // Now known empty: the control draws disabled (no button to press).
  expect(await ui.find({ type: 'Button', key: 'ccb-master' })).toBeUndefined()
  await ui.unmount()
})

test('cancel stops the call, keeps the draft, and only one call runs at a time', async ($, on) => {
  let release: () => void = () => undefined
  const { h, clock } = engine(on, {
    draft: 'slow one',
    reply: () =>
      new Promise(resolve => {
        release = () => resolve({ isAnswered: true, text: 'Late rewrite.' })
      }),
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  const pending = ui.press({ key: 'ccb-master' } as never)
  await clock.settle()
  // While running there is no Master button to press twice.
  expect(await ui.find({ type: 'Button', key: 'ccb-master' })).toBeUndefined()
  expect(await textOf(ui as never)).toContain('Rewriting')
  await ui.press({ key: 'ccb-cancel' } as never)
  release()
  await pending
  expect(h.modelCalls).toBe(1)
  expect(h.fills).toEqual([])
  expect(h.draft).toBe('slow one')
  expect(await textOf(ui as never)).toContain('Cancelled')
  await ui.unmount()
})

test('when the box refuses the text, a copy fallback is offered', async ($, on) => {
  const { h } = engine(on, { draft: 'x', fillRefused: true })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.draft).toBe('x')
  expect(await ui.find({ type: 'Button', key: 'ccb-copy' })).toBeDefined()
  await ui.press({ key: 'ccb-copy' } as never)
  await ui.unmount()
})

test('passive monitoring makes zero model calls', async ($, on) => {
  const { h, clock } = engine(on)
  await start($)
  for (let i = 0; i < 5; i++) {
    await $.session.measure({ ...USAGE, changed: ['context', 'rateLimits', 'promptCache'] } as never)
  }
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await clock.advance(2 * 3_600_000) // two idle hours of ticking countdowns
  await textOf(ui as never)
  await ui.unmount()
  expect(h.modelCalls).toBe(0)
})

test('measure updates figures; /clear resets them and the draft memory', async ($, on) => {
  const { h } = engine(on, { draft: 'one' })
  await start($)
  await $.session.measure({
    context: { tokens: 20_000, window: 1_000_000, percent: 2 },
    rateLimits: USAGE.rateLimits,
    changed: ['context'],
  } as never)
  let ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  expect(await textOf(ui as never)).toContain('20k/1M')
  await ui.press({ key: 'ccb-master' } as never)
  await ui.unmount()
  await $.session.end({ reason: 'clear' } as never)
  ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  const all = await textOf(ui as never)
  expect(all).toContain('waiting')
  expect(all).not.toContain('Rewritten')
  expect(h.modelCalls).toBe(1)
  await ui.unmount()
})

test('measure shows the auto-compact window, not the larger model window', async ($, on) => {
  const context = { tokens: 100_000, window: 1_000_000, percent: 10 }
  const breakdown = { totalTokens: 105_000, rawMaxTokens: 500_000, percentage: 21 }
  engine(on, { usage: { ...USAGE, context: { ...context, breakdown } } })
  await start($)
  await $.session.measure({ context, rateLimits: USAGE.rateLimits, changed: ['context'] } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  const all = await textOf(ui as never)
  expect(all).toContain('21%')
  expect(all).toContain('105k/500k')
  await ui.unmount()
})

test('a survey keeps the band', async ($, on) => {
  engine(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>survey</Text>
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, hasSurvey: true } } as never)
  expect(await textOf(ui as never)).toBe('survey')
  await ui.unmount()
})

test('a lone "." goes through untouched, with no model call', async ($, on) => {
  const { h } = engine(on, { draft: '.' })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.modelCalls).toBe(0)
  expect(h.fills).toEqual([])
  expect(h.draft).toBe('.')
  expect(await textOf(ui as never)).toContain('Nothing to improve')
  await ui.unmount()
})

test('<unchanged/> leaves a clear draft as it is', async ($, on) => {
  const { h } = engine(on, { draft: 'continue', reply: async () => ({ isAnswered: true, text: '<unchanged/>' }) })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.modelCalls).toBe(1)
  expect(h.fills).toEqual([])
  expect(h.draft).toBe('continue')
  expect(await textOf(ui as never)).toContain('nothing to improve')
  await ui.unmount()
})

test('the recent conversation goes along as background', async ($, on) => {
  const { h } = engine(on, {
    draft: 'make the popup more profesional',
    messages: [
      { role: 'user', text: 'Add a signup popup to the landing page', toolUses: [] },
      { role: 'assistant', text: 'Added SignupPopup in src/Popup.tsx', toolUses: [{ tool: 'Edit' }] },
    ],
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.prompts[0]).toContain('make the popup more profesional')
  // Engines before session.messages (the 2.1.325 CLI) rewrite without context.
  const canRead = !h.prompts[0]?.includes('No earlier conversation')
  if (canRead) {
    expect(h.prompts[0]).toContain('<conversation>')
    expect(h.prompts[0]).toContain('SignupPopup in src/Popup.tsx')
    expect(h.prompts[0]).toContain('[tools: Edit]')
  } else {
    expect(h.prompts[0]).toContain('No earlier conversation')
  }
  await ui.unmount()
})

test('Undo and Redo switch between the original and the rewrite', async ($, on) => {
  const { h } = engine(on, { draft: 'fix bug', reply: async () => ({ isAnswered: true, text: '<improved_prompt>Fix the login bug.</improved_prompt>' }) })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.draft).toBe('Fix the login bug.')
  await ui.press({ key: 'ccb-undo' } as never)
  expect(h.draft).toBe('fix bug')
  expect(await textOf(ui as never)).toContain('Original restored')
  await ui.press({ key: 'ccb-redo' } as never)
  expect(h.draft).toBe('Fix the login bug.')
  expect(await ui.find({ type: 'Button', key: 'ccb-undo' })).toBeDefined()
  expect(h.modelCalls).toBe(1)
  await ui.unmount()
})

test("the editor's own undo and redo keep the bar in step", async ($, on) => {
  const { h } = engine(on, { draft: 'fix bug', reply: async () => ({ isAnswered: true, text: 'Fix the login bug.' }) })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  // Ctrl+Z in the prompt box brings the original back.
  h.draft = 'fix bug'
  await ($.prompt as unknown as { change: (e: object) => Promise<unknown> }).change({ text: 'fix bug', cursor: 7, origin: { kind: 'undo' } } as never)
  expect(await ui.find({ type: 'Button', key: 'ccb-redo' })).toBeDefined()
  // Ctrl+Y brings the rewrite back.
  h.draft = 'Fix the login bug.'
  await ($.prompt as unknown as { change: (e: object) => Promise<unknown> }).change({ text: 'Fix the login bug.', cursor: 18, origin: { kind: 'app' } } as never)
  expect(await ui.find({ type: 'Button', key: 'ccb-undo' })).toBeDefined()
  await ui.unmount()
})

test('a model that refuses the effort setting is asked once more without it', async ($, on) => {
  let n = 0
  const { h } = engine(on, {
    draft: 'add tests',
    reply: async () => (++n === 1 ? { isAnswered: false, reason: 'api-error', status: 400 } : { isAnswered: true, text: 'Add unit tests.' }),
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as never)
  await ui.press({ key: 'ccb-master' } as never)
  expect(h.modelCalls).toBe(2)
  expect(h.draft).toBe('Add unit tests.')
  await ui.unmount()
})


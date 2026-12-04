/** One rate-limit window as the engine last reported it. */
export type LimitReading = {
  percentUsed: number
  /** When the window resets, in epoch milliseconds; absent when not reported. */
  resetsAt?: number
}

/** The engine's own usage figures, copied as reported (never estimated). */
export type UsageSnapshot = {
  /** `$.clock.now()` when the figures were read. */
  readAt: number
  context: { percent?: number; tokens?: number; window: number } | null
  fiveHour: LimitReading | null
  sevenDay: LimitReading | null
  cache: {
    isWarm: boolean
    expiresAt?: number
    ttl: string
    missCause?: string
  } | null
}

/** Where the Master Prompt flow stands. */
export type EnhancePhase =
  | 'idle'
  | 'running'
  | 'review'
  /** The rewrite was undone (button, native undo, ctrl+-): redo is available. */
  | 'undone'
  | 'conflict'
  | 'fallback'
  | 'error'

export type EnhanceState = {
  phase: EnhancePhase
  /** The draft as it stood when the person pressed the button (session memory only). */
  original?: string
  /** The rewritten prompt. */
  improved?: string
  /** A short status line for the band. */
  message?: string
  /** How long the rewrite took, in milliseconds. */
  elapsedMs?: number
  /** Characters streamed so far while running. */
  progress?: number
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-control-bar': {
      usage: Shaped<UsageSnapshot | null>
      enhance: Shaped<EnhanceState>
      now: number
      hasDraft: boolean | null
    }
  }
}

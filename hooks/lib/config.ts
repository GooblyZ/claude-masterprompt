// Configuration: the userConfig values from plugin.json, validated.

export const MODELS = ['haiku', 'sonnet', 'opus'] as const
export const DEFAULT_MODEL = 'sonnet'

/** The Master Prompt model alias; anything unexpected falls back to the default. */
export function modelFrom(options: unknown): string {
  const value = (options as { model?: unknown } | null | undefined)?.model

  return typeof value === 'string' && (MODELS as readonly string[]).includes(value) ? value : DEFAULT_MODEL
}

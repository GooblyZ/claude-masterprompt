// Circular progress: a real SVG ring where the surface draws Svg,
// and a quarter-circle glyph in the terminal.

import { HEX_COLOR, type Level } from '../lib/levels'

/** ○ ◔ ◑ ◕ ●, or ◌ when there is no figure. */
export function ringGlyph(percent: number | undefined): string {
  if (percent === undefined || !Number.isFinite(percent)) return '◌'
  const p = Math.max(0, Math.min(100, percent))
  if (p < 12.5) return '○'
  if (p < 37.5) return '◔'
  if (p < 62.5) return '◑'
  if (p < 87.5) return '◕'

  return '●'
}

/** A 16px ring: a faint track and an arc for the used fraction. */
export function ringSvg(percent: number | undefined, level: Level, size = 16): string {
  const stroke = 2.5
  const r = (size - stroke) / 2
  const c = size / 2
  const circumference = 2 * Math.PI * r
  const known = percent !== undefined && Number.isFinite(percent)
  const fraction = known ? Math.max(0, Math.min(1, percent / 100)) : 0
  const dash = (circumference * fraction).toFixed(2)
  const track = known
    ? `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#8b8b8b" stroke-opacity="0.28" stroke-width="${stroke}"/>`
    : `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#8b8b8b" stroke-opacity="0.45" stroke-width="${stroke}" stroke-dasharray="2 2"/>`
  const arc =
    known && fraction > 0
      ? `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${HEX_COLOR[level]}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${dash} ${circumference.toFixed(2)}" transform="rotate(-90 ${c} ${c})"/>`
      : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${track}${arc}</svg>`
}

/** A small filled dot for the cache state. */
export function dotSvg(hex: string, size = 10): string {
  const c = size / 2

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${c - 1}" fill="${hex}"/></svg>`
}

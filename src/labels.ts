// Label colours come from Gitea as hex, while badges and chips need readable text on any colour.

/** `#rrggbb` in lowercase, or null when the server gave no usable colour. */
export function normalizeLabelColor(color: unknown): string | null {
  if (typeof color !== 'string') return null
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim())
  return match ? `#${match[1].toLowerCase()}` : null
}

const DARK_TEXT = '#1b1c1d'
const LIGHT_TEXT = '#fff'

function luminance(hex: string): number {
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(full.slice(at, at + 2), 16) / 255)
  const linear = (channel: number) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

function contrast(one: number, other: number): number {
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
}

/** Solid label fill and readable text, or null when there is no usable colour. */
export function labelChipColors(color: string | null): { background: string; text: string } | null {
  const hex = normalizeLabelColor(color)
  if (!hex) return null
  const fill = luminance(hex)
  return {
    background: hex,
    text: contrast(fill, luminance(DARK_TEXT)) >= contrast(fill, luminance(LIGHT_TEXT)) ? DARK_TEXT : LIGHT_TEXT
  }
}

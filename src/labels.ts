// Label colours come from Gitea as hex, while badges and chips need readable text on any colour.

/** `#rrggbb` in lowercase, or null when the server gave no usable colour. */
export function normalizeLabelColor(color: unknown): string | null {
  if (typeof color !== 'string') return null
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim())
  return match ? `#${match[1].toLowerCase()}` : null
}

/** Solid label fill and readable text, or null when there is no usable colour. */
export function labelChipColors(color: string | null): { background: string; text: string } | null {
  const hex = normalizeLabelColor(color)
  if (!hex) return null
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return { background: hex, text: red * 0.299 + green * 0.587 + blue * 0.114 > 150 ? '#1b1c1d' : '#fff' }
}

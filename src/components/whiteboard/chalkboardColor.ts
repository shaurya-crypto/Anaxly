import { anaxlyTheme } from '@/config/theme'

// High-contrast studio board chalk pigments (designed for crisp >= 5:1 readability on matte archival ivory board)
export const INK_PRIMARY = '#141B24'
export const INK_SECONDARY = '#334155'
export const INK_MUTED = '#526071'
export const INK_BOTANICAL = '#166534'
export const INK_CORAL = '#B91C1C'
export const INK_CORAL_SOFT = '#FEF2F2'
export const INK_BLUE = '#1D4ED8'
export const INK_AMBER = '#B45309'
export const INK_PURPLE = '#6D28D9'
export const INK_ROSE = '#BE185D'
export const INK_CYAN = '#0E7490'
export const INK_EMERALD = '#15803D'
export const BORDER_SUBTLE = '#D8D4C8'
export const CANVAS_BG = '#F8F5ED'

export const resolveChalkColor = (colorInput?: string, fallback = INK_PRIMARY): string => {
  if (!colorInput) return fallback
  const c = colorInput.trim().toLowerCase()
  if (c === 'coral' || c === 'red' || c === 'terracotta') return INK_CORAL
  if (c === 'orange' || c === 'warm' || c === 'amber' || c === 'yellow' || c === 'gold' || c === 'ochre') return INK_AMBER
  if (c === 'botanical' || c === 'green' || c === 'sage' || c === 'emerald') return INK_BOTANICAL
  if (c === 'blue' || c === 'sky' || c === 'indigo' || c === 'navy') return INK_BLUE
  if (c === 'cyan' || c === 'teal') return INK_CYAN
  if (c === 'purple' || c === 'violet' || c === 'lavender') return INK_PURPLE
  if (c === 'rose' || c === 'pink' || c === 'magenta') return INK_ROSE
  if (c === 'muted' || c === 'gray' || c === 'grey') return INK_MUTED
  if (c === 'secondary' || c === 'dark_gray') return INK_SECONDARY
  if (c === 'primary' || c === 'white' || c === 'chalk_white' || c === 'black') return INK_PRIMARY
  if (c.startsWith('#') || c.startsWith('rgb')) return colorInput
  return fallback
}

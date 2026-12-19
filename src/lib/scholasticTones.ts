export type ScholasticToneKey = 'navy' | 'cobalt' | 'sage' | 'amber' | 'plum' | 'teal'

export interface ScholasticToneStyle {
  key: ScholasticToneKey
  /** Pill / tag styling (1px border + soft tint + AA ink). */
  chip: string
  /** Small 1px-bordered icon square styling. */
  iconBox: string
  /** Soft outer card bezel / border accent. */
  cardBorder: string
  /** Top hairline bar or accent underline class. */
  topRule: string
  /** Solid indicator dot. */
  dot: string
  /** Progress fill bar color. */
  bar: string
  /** High-contrast foreground ink class. */
  ink: string
}

export const SCHOLASTIC_TONES: Record<ScholasticToneKey, ScholasticToneStyle> = {
  navy: {
    key: 'navy',
    chip: 'border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)] text-[var(--tone-navy-ink)]',
    iconBox: 'border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)] text-[var(--tone-navy-ink)]',
    cardBorder: 'border-[var(--tone-navy-border)]',
    topRule: 'border-t-2 border-t-[var(--tone-navy-bg)]',
    dot: 'bg-[var(--tone-navy-bg)]',
    bar: 'bg-[var(--tone-navy-bg)]',
    ink: 'text-[var(--tone-navy-ink)]',
  },
  cobalt: {
    key: 'cobalt',
    chip: 'border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)]',
    iconBox: 'border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)]',
    cardBorder: 'border-[var(--tone-cobalt-border)]',
    topRule: 'border-t-2 border-t-[var(--tone-cobalt-ink)]',
    dot: 'bg-[var(--tone-cobalt-ink)]',
    bar: 'bg-[var(--tone-cobalt-ink)]',
    ink: 'text-[var(--tone-cobalt-ink)]',
  },
  sage: {
    key: 'sage',
    chip: 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]',
    iconBox: 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]',
    cardBorder: 'border-[var(--tone-sage-border)]',
    topRule: 'border-t-2 border-t-[var(--tone-sage-ink)]',
    dot: 'bg-[var(--tone-sage-ink)]',
    bar: 'bg-[var(--tone-sage-ink)]',
    ink: 'text-[var(--tone-sage-ink)]',
  },
  amber: {
    key: 'amber',
    chip: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]',
    iconBox: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]',
    cardBorder: 'border-[var(--tone-amber-border)]',
    topRule: 'border-t-2 border-t-[var(--tone-amber-ink)]',
    dot: 'bg-[var(--tone-amber-ink)]',
    bar: 'bg-[var(--tone-amber-ink)]',
    ink: 'text-[var(--tone-amber-ink)]',
  },
  plum: {
    key: 'plum',
    chip: 'border-[var(--tone-plum-border)] bg-[var(--tone-plum-soft)] text-[var(--tone-plum-ink)]',
    iconBox: 'border-[var(--tone-plum-border)] bg-[var(--tone-plum-soft)] text-[var(--tone-plum-ink)]',
    cardBorder: 'border-[var(--tone-plum-border)]',
    topRule: 'border-t-2 border-t-[var(--tone-plum-ink)]',
    dot: 'bg-[var(--tone-plum-ink)]',
    bar: 'bg-[var(--tone-plum-ink)]',
    ink: 'text-[var(--tone-plum-ink)]',
  },
  teal: {
    key: 'teal',
    chip: 'border-[var(--tone-teal-border)] bg-[var(--tone-teal-soft)] text-[var(--tone-teal-ink)]',
    iconBox: 'border-[var(--tone-teal-border)] bg-[var(--tone-teal-soft)] text-[var(--tone-teal-ink)]',
    cardBorder: 'border-[var(--tone-teal-border)]',
    topRule: 'border-t-2 border-t-[var(--tone-teal-ink)]',
    dot: 'bg-[var(--tone-teal-ink)]',
    bar: 'bg-[var(--tone-teal-ink)]',
    ink: 'text-[var(--tone-teal-ink)]',
  },
}

/**
 * Deterministic subject -> tonal family mapper across Classes 9-12.
 * Ensures Mathematics, Physics, Chemistry, Science/Biology, Economics, and Accountancy/BST
 * stay visually distinct yet harmonious across Schedule, Home, Syllabus, and Practice views.
 */
export function getSubjectTone(subject?: string | null): ScholasticToneStyle {
  const s = (subject || '').toLowerCase()
  if (s.includes('chem')) return SCHOLASTIC_TONES.plum
  if (s.includes('phys')) return SCHOLASTIC_TONES.navy
  if (s.includes('bio') || s.includes('scien')) return SCHOLASTIC_TONES.sage
  if (s.includes('account') || s.includes('bus') || s.includes('comm')) return SCHOLASTIC_TONES.teal
  if (s.includes('econ') || s.includes('stat')) return SCHOLASTIC_TONES.amber
  return SCHOLASTIC_TONES.cobalt
}

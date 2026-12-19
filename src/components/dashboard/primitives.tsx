import * as React from 'react'
import { cn } from '@/lib/utils'
import { SCHOLASTIC_TONES, type ScholasticToneKey } from '@/lib/scholasticTones'

type DashCardTone = 'surface' | 'soft' | 'primary'
type DashCardSize = 'sm' | 'md' | 'lg'

const toneClasses: Record<DashCardTone, string> = {
  surface:
    'bg-surface border-border-subtle text-ink-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.72),0_1px_2px_rgba(31,56,82,0.05),0_8px_24px_-16px_rgba(31,56,82,0.08)]',
  soft:
    'bg-canvas-soft/90 border-border-subtle text-ink-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]',
  primary:
    'bg-accent-primary border-accent-primary text-on-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_14px_32px_-14px_rgba(31,56,82,0.42)]',
}

const sizeClasses: Record<DashCardSize, string> = {
  sm: 'rounded-lg p-4',
  md: 'rounded-xl p-6',
  lg: 'rounded-3xl p-8',
}

interface DashCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: DashCardTone
  size?: DashCardSize
}

/** Dashboard container. `size` sets radius and padding together so nested cards can step down a level. */
export const DashCard = React.forwardRef<HTMLDivElement, DashCardProps>(
  ({ tone = 'surface', size = 'md', className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('border', toneClasses[tone], sizeClasses[size], className)}
      {...props}
    />
  )
)
DashCard.displayName = 'DashCard'

interface StatTileProps extends React.HTMLAttributes<HTMLDivElement> {
  label: string
  value: React.ReactNode
  unit?: string
  hint?: React.ReactNode
  icon?: React.ReactNode
  tone?: ScholasticToneKey
}

/** Single metric: label, value with optional unit, and a one-line hint. */
export function StatTile({ label, value, unit, hint, icon, tone, className, ...props }: StatTileProps) {
  const toneStyle = tone ? SCHOLASTIC_TONES[tone] : null
  return (
    <DashCard
      tone={tone ? 'surface' : 'soft'}
      size="sm"
      className={cn(
        'flex flex-col gap-2 transition-[border-color,background-color] duration-150 hover:border-border-strong/80',
        toneStyle ? `${toneStyle.cardBorder} ${toneStyle.topRule}` : 'hover:bg-canvas-soft',
        className
      )}
      {...props}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-medium tracking-wide text-ink-muted">
        <span>{label}</span>
        {icon && toneStyle ? (
          <span className={cn('inline-flex h-6 w-6 items-center justify-center rounded-md border', toneStyle.iconBox)}>
            {icon}
          </span>
        ) : (
          icon
        )}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className={cn('text-3xl font-semibold tracking-tight tabular-nums leading-none', toneStyle ? toneStyle.ink : 'text-ink-primary')}>
          {value}
        </span>
        {unit && <span className="text-sm font-medium text-ink-muted">{unit}</span>}
      </div>
      {hint && <p className="text-xs leading-relaxed text-ink-secondary">{hint}</p>}
    </DashCard>
  )
}

interface SectionHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode
  description?: React.ReactNode
  /** Right-aligned slot for a button or link. */
  action?: React.ReactNode
  as?: 'h1' | 'h2' | 'h3'
}

/** Title, optional description, and an optional action aligned to the end. */
export function SectionHeader({
  title,
  description,
  action,
  as: Heading = 'h2',
  className,
  ...props
}: SectionHeaderProps) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-3', className)} {...props}>
      <div className="min-w-0 space-y-1">
        <Heading className="font-editorial text-2xl tracking-[-0.015em] leading-tight text-ink-primary">{title}</Heading>
        {description && <p className="max-w-prose text-sm leading-relaxed text-ink-secondary">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

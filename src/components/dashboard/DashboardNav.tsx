'use client'

import React from 'react'
import { cn } from '@/lib/utils'

export interface NavItem {
  id: string
  label: string
  /** Material Symbols icon name. */
  icon: string
  onSelect: () => void
  /** Shows a small status dot, e.g. the tutor is available. */
  badge?: string
  /** Displays a subtle frosted "Coming soon" tag when gated. */
  comingSoon?: boolean
}

interface DashboardNavProps {
  items: NavItem[]
  activeId: string
  ariaLabel: string
  className?: string
}

/** Single navigation list shared by the desktop sidebar and the mobile drawer. */
export function DashboardNav({ items, activeId, ariaLabel, className }: DashboardNavProps) {
  return (
    <nav aria-label={ariaLabel} className={cn('space-y-1', className)}>
      {items.map((item) => {
        const active = item.id === activeId
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onSelect}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2 text-left text-sm font-medium transition-[background-color,color,transform,box-shadow] duration-150 active:scale-[0.985]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
              active
                ? 'bg-accent-primary text-on-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_4px_12px_-4px_rgba(31,56,82,0.32)]'
                : 'text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
            )}
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-xl"
              style={{ fontVariationSettings: active ? '"FILL" 1' : '"FILL" 0' }}
            >
              {item.icon}
            </span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.comingSoon && (
              <span
                className={cn(
                  'shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium backdrop-blur-xs',
                  active
                    ? 'border-white/25 bg-white/15 text-white'
                    : 'border-border-subtle bg-surface/80 text-ink-muted'
                )}
              >
                Coming soon
              </span>
            )}
            {item.badge && !item.comingSoon && (
              <span className="inline-flex items-center">
                <span className="h-2 w-2 rounded-full bg-accent-sage" aria-hidden="true" />
                <span className="sr-only">{item.badge}</span>
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}

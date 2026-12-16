'use client'

import React, { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

export interface AnimatedSelectOption {
  value: string
  label: string
}

interface AnimatedSelectProps {
  id?: string
  value: string
  onChange: (value: string) => void
  options: AnimatedSelectOption[]
  placeholder?: string
  className?: string
  buttonClassName?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

export function AnimatedSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  className = '',
  buttonClassName = '',
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: AnimatedSelectProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const prefersReducedMotion = useReducedMotion()
  const fallbackId = useId()
  const buttonId = id || fallbackId

  const selectedOption = options.find((o) => o.value === value) || null

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={buttonId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border-subtle bg-canvas px-3 text-left text-sm text-ink-primary transition-colors hover:border-border-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${buttonClassName}`}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: open ? 180 : 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="material-symbols-outlined shrink-0 text-lg text-ink-muted"
        >
          expand_more
        </motion.span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-labelledby={buttonId}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.985 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="absolute left-0 top-full z-50 mt-1.5 max-h-64 w-full min-w-[min(180px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-border-subtle bg-surface p-1 shadow-soft focus:outline-none"
          >
            {options.length === 0 ? (
              <li className="px-3 py-2 text-xs text-ink-muted">{placeholder}</li>
            ) : (
              options.map((opt) => {
                const active = opt.value === value
                return (
                  <li key={opt.value} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(opt.value)
                        setOpen(false)
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                        active
                          ? 'bg-accent-primary-soft font-medium text-primary'
                          : 'text-ink-primary hover:bg-canvas-soft'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {active && (
                        <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-base text-primary">
                          check
                        </span>
                      )}
                    </button>
                  </li>
                )
              })
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}

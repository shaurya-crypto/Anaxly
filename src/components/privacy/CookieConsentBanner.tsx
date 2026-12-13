'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Analytics } from '@vercel/analytics/next'
import { Cookie } from 'lucide-react'

const CONSENT_STORAGE_KEY = 'anaxly_cookie_consent'
const SUPPRESSED_ROUTES = [/\/class(\/|$)/, /\/exam(\/|$)/]

type ConsentChoice = 'all' | 'essential'

function readStoredConsent(): ConsentChoice | null {
  if (typeof window === 'undefined') return null
  try {
    const val = window.localStorage.getItem(CONSENT_STORAGE_KEY)
    if (val === 'all' || val === 'essential') return val
    return null
  } catch {
    return null
  }
}

export function CookieConsentBanner() {
  const pathname = usePathname()
  const prefersReducedMotion = useReducedMotion()

  const [mounted, setMounted] = useState(false)
  const [consent, setConsent] = useState<ConsentChoice | null>(null)

  useEffect(() => {
    setConsent(readStoredConsent())
    setMounted(true)
  }, [])

  const choose = (choice: ConsentChoice) => {
    setConsent(choice)
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, choice)
    } catch {}
  }

  const suppressed = SUPPRESSED_ROUTES.some((rx) => rx.test(pathname || ''))
  const showBanner = mounted && consent === null && !suppressed

  return (
    <>
      {mounted && consent === 'all' && <Analytics />}

      <AnimatePresence>
        {showBanner && (
          <motion.aside
            role="region"
            aria-label="Cookie preferences"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.98 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
            }
            className="fixed bottom-4 left-4 right-4 z-40 sm:bottom-5 sm:left-5 sm:right-auto sm:w-full sm:max-w-[390px]"
          >
            {/* Outer warm vellum bezel + crisp inner card */}
            <div className="rounded-[22px] border border-[var(--border-subtle)] bg-[var(--canvas-soft)]/95 p-1.5 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.16)] backdrop-blur-md">
              <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--canvas-surface)] p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--canvas-soft)] text-[var(--accent-primary)]"
                  >
                    <Cookie className="h-4 w-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h2 className="font-serif text-base font-medium leading-snug text-[var(--ink-primary)]">
                      Cookies &amp; privacy
                    </h2>
                    <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                      We use essential cookies to keep you signed in and secure. Optional analytics help us improve lessons and study tools.{' '}
                      <Link
                        href="/privacy"
                        className="font-medium text-[var(--ink-primary)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink-primary)]"
                      >
                        Privacy Policy
                      </Link>
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => choose('essential')}
                    className="inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--canvas-base)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition-[background-color,border-color,transform] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--canvas-soft)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-warm)]"
                  >
                    Essential only
                  </button>
                  <button
                    type="button"
                    onClick={() => choose('all')}
                    className="inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-xl bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[var(--accent-primary-hover)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-warm)] focus-visible:ring-offset-2"
                  >
                    Allow all
                  </button>
                </div>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  )
}

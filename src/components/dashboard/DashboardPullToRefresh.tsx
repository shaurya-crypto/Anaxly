'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { RefreshCw } from 'lucide-react'

const DISABLED_ROUTE_PATTERNS = [
  /\/class(\/|$)/,
  /\/exam(\/|$)/,
  /\/flowchart(\/|$)/,
  /\/tool\/sketch-pad(\/|$)/,
]

const TOUCH_THRESHOLD = 105
const WHEEL_THRESHOLD = 260
const TOP_SETTLE_MS = 260
const COOLDOWN_MS = 1600

function hasScrollableAncestorAboveZero(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el)
    const oy = style.overflowY
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2 && el.scrollTop > 0) {
      return true
    }
    el = el.parentElement
  }
  return false
}

function hasOpenModal(): boolean {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'))
}

/**
 * Global pull-to-refresh / top-overscroll gesture for dashboard pages
 * (deliberate touch pull-down or sustained upward wheel scroll at scrollY === 0).
 */
export function DashboardPullToRefresh() {
  const router = useRouter()
  const pathname = usePathname()
  const prefersReducedMotion = useReducedMotion()

  const [pullPx, setPullPx] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  const disabled = DISABLED_ROUTE_PATTERNS.some((rx) => rx.test(pathname || ''))
  const pullRef = useRef(0)
  const refreshingRef = useRef(false)
  const lastRefreshAtRef = useRef(0)
  const settledAtTopAtRef = useRef(0)
  const wasAboveZeroRef = useRef(false)
  const isTouchModeRef = useRef(false)
  const touchStartYRef = useRef<number | null>(null)
  const wheelResetTimerRef = useRef<number | null>(null)

  const setPullSafe = useCallback((val: number) => {
    pullRef.current = val
    setPullPx(val)
  }, [])

  const triggerRefresh = useCallback(() => {
    const now = Date.now()
    if (refreshingRef.current || now - lastRefreshAtRef.current < COOLDOWN_MS) {
      setPullSafe(0)
      return
    }
    refreshingRef.current = true
    lastRefreshAtRef.current = now
    setRefreshing(true)
    setPullSafe(TOUCH_THRESHOLD)

    window.dispatchEvent(new CustomEvent('anaxly:page-refresh'))
    router.refresh()

    window.setTimeout(() => {
      refreshingRef.current = false
      setRefreshing(false)
      setPullSafe(0)
    }, 700)
  }, [router, setPullSafe])

  useEffect(() => {
    if (disabled) {
      setPullSafe(0)
      return
    }

    wasAboveZeroRef.current = window.scrollY > 2
    settledAtTopAtRef.current = window.scrollY <= 2 ? Date.now() : 0

    const onScroll = () => {
      const atTop = window.scrollY <= 2
      if (!atTop) {
        wasAboveZeroRef.current = true
        settledAtTopAtRef.current = 0
        if (pullRef.current > 0 && !refreshingRef.current) {
          setPullSafe(0)
        }
      } else if (wasAboveZeroRef.current) {
        wasAboveZeroRef.current = false
        settledAtTopAtRef.current = Date.now()
      }
    }

    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current || hasOpenModal()) return
      if (window.scrollY > 2) return
      if (hasScrollableAncestorAboveZero(e.target)) return
      isTouchModeRef.current = true
      touchStartYRef.current = e.touches[0]?.clientY ?? null
    }

    const onTouchMove = (e: TouchEvent) => {
      if (touchStartYRef.current === null || refreshingRef.current) return
      if (window.scrollY > 2) {
        touchStartYRef.current = null
        setPullSafe(0)
        return
      }
      const currentY = e.touches[0]?.clientY ?? touchStartYRef.current
      const delta = currentY - touchStartYRef.current
      if (delta <= 0) {
        setPullSafe(0)
        return
      }
      const damped = Math.min(TOUCH_THRESHOLD + 24, Math.round(delta * 0.42))
      setPullSafe(damped)
    }

    const onTouchEnd = () => {
      if (touchStartYRef.current === null) return
      touchStartYRef.current = null
      if (pullRef.current >= TOUCH_THRESHOLD) {
        triggerRefresh()
      } else {
        setPullSafe(0)
      }
    }

    const onWheel = (e: WheelEvent) => {
      if (refreshingRef.current || hasOpenModal()) return
      if (Date.now() - lastRefreshAtRef.current < COOLDOWN_MS) return

      // Ignore inertia tail right after arriving at top of page
      if (window.scrollY > 2 || e.deltaY >= 0) {
        if (pullRef.current > 0) setPullSafe(0)
        return
      }
      if (settledAtTopAtRef.current > 0 && Date.now() - settledAtTopAtRef.current < TOP_SETTLE_MS) {
        return
      }
      if (hasScrollableAncestorAboveZero(e.target)) return

      isTouchModeRef.current = false
      const step = Math.min(22, Math.max(4, Math.abs(e.deltaY) * 0.16))
      const next = Math.min(WHEEL_THRESHOLD + 20, Math.round(pullRef.current + step))
      setPullSafe(next)

      if (wheelResetTimerRef.current) {
        window.clearTimeout(wheelResetTimerRef.current)
      }

      if (next >= WHEEL_THRESHOLD) {
        triggerRefresh()
        return
      }

      wheelResetTimerRef.current = window.setTimeout(() => {
        if (!refreshingRef.current) {
          setPullSafe(0)
        }
      }, 360)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })

    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('wheel', onWheel)
      if (wheelResetTimerRef.current) {
        window.clearTimeout(wheelResetTimerRef.current)
      }
    }
  }, [disabled, setPullSafe, triggerRefresh])

  if (disabled) return null

  const activeThreshold = isTouchModeRef.current ? TOUCH_THRESHOLD : WHEEL_THRESHOLD
  const progress = refreshing ? 1 : Math.min(1, pullPx / activeThreshold)
  const active = refreshing || pullPx > 28
  const circumference = 2 * Math.PI * 13

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center" aria-live="polite">
      <AnimatePresence>
        {active && (
          <motion.div
            role="status"
            aria-label={refreshing ? 'Refreshing page' : 'Pull to refresh'}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -16, scale: 0.9 }}
            animate={{
              opacity: 1,
              y: refreshing ? 8 : Math.min(20, Math.round(progress * 20)),
              scale: 1,
            }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.9 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.32, 0.72, 0, 1] }
            }
            className="relative flex h-10 w-10 items-center justify-center rounded-full border border-border-subtle bg-surface/95 shadow-md backdrop-blur-md"
          >
            {!refreshing && (
              <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="text-border-subtle/50"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - progress)}
                  className="text-primary transition-[stroke-dashoffset] duration-75"
                />
              </svg>
            )}
            <RefreshCw
              className={`h-4 w-4 text-primary ${refreshing ? 'animate-spin' : ''}`}
              style={
                refreshing || prefersReducedMotion
                  ? undefined
                  : { transform: `rotate(${Math.round(progress * 270)}deg)` }
              }
              aria-hidden="true"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

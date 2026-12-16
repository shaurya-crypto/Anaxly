'use client'

import React, { useEffect, useState } from 'react'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'

/** Compact Focus Points badge; refreshes live when the classroom/practice flows emit `anaxly:focus-updated`. */
export function FocusPointsPill({ initialPoints, onSelect, dark = false }: { initialPoints?: number | null; onSelect?: () => void; dark?: boolean }) {
  const [points, setPoints] = useState<number | null>(typeof initialPoints === 'number' ? initialPoints : null)
  const [toast, setToast] = useState<string | null>(null)
  const pointsRef = React.useRef<number | null>(points)
  pointsRef.current = points

  useEffect(() => {
    let cancelled = false
    if (points === null) {
      const cached = peekClientCache<any>('leaderboard:weekly')
      if (cached?.me && typeof cached.me.focusPoints === 'number') {
        setPoints(Number(cached.me.focusPoints))
      }
      void fetchClientCached<any>({
        key: 'leaderboard:weekly',
        url: '/api/focus/leaderboard?mode=weekly',
        ttlMs: 45_000,
        validate: (j) => Boolean(j?.ok && j?.me),
        onFresh: (j) => {
          if (!cancelled && j?.me) setPoints(Number(j.me.focusPoints))
        },
      }).then((j) => {
        if (!cancelled && j?.me) setPoints(Number(j.me.focusPoints))
      })
    }
    const onUpdate = (e: Event) => {
      const fp = (e as CustomEvent).detail?.focusPoints
      if (typeof fp === 'number') {
        const prev = pointsRef.current
        if (prev !== null && fp !== prev) {
          setToast(`${fp > prev ? '+' : ''}${fp - prev} Focus Points`)
          window.setTimeout(() => setToast(null), 3500)
        }
        setPoints(fp)
      }
    }
    window.addEventListener('anaxly:focus-updated', onUpdate)
    return () => {
      cancelled = true
      window.removeEventListener('anaxly:focus-updated', onUpdate)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`Focus Points: ${points ?? 'loading'}. Open leaderboard.`}
      className={dark
        ? 'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-[#E8EAED] hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60'
        : 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'}
    >
      <span aria-hidden="true" className="material-symbols-outlined text-lg text-primary">trophy</span>
      <span className="tabular-nums">{points === null ? '--' : points}</span>
      <span className="hidden text-xs text-ink-muted lg:inline">Focus</span>
      <span role="status" aria-live="polite" className={toast ? 'text-xs font-medium text-primary' : 'sr-only'}>{toast}</span>
    </button>
  )
}

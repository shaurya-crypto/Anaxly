'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'

interface Quest {
  subject: string
  chapterLabel: string
  bonusPoints: number
}

/** Shows only while a missed class can still be recovered (48h window). */
export function RecoveryQuestCard({ userId }: { userId: string }) {
  const [quest, setQuest] = useState<Quest | null>(null)

  useEffect(() => {
    let cancelled = false
    const cached = peekClientCache<any>('leaderboard:weekly')
    if (cached?.me?.activeRecoveryQuest) {
      setQuest(cached.me.activeRecoveryQuest)
    }
    void fetchClientCached<any>({
      key: 'leaderboard:weekly',
      url: '/api/focus/leaderboard?mode=weekly',
      ttlMs: 45_000,
      validate: (j) => Boolean(j?.ok && j?.me),
      onFresh: (j) => {
        if (!cancelled) setQuest(j?.me?.activeRecoveryQuest || null)
      },
    }).then((j) => {
      if (!cancelled && j?.me) setQuest(j.me.activeRecoveryQuest || null)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!quest) return null
  return (
    <section aria-label="Recovery Quest" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
      <p className="min-w-0 text-sm text-ink-primary">
        <span className="font-semibold">Recover +{quest.bonusPoints} Focus Points.</span>{' '}
        Finish your missed {quest.subject} class ({quest.chapterLabel}) and score 75% or more on its quiz within 48 hours.
      </p>
      <Link
        href={`/dashboard/${userId}/schedule`}
        className="inline-flex min-h-10 shrink-0 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
      >
        Open schedule
      </Link>
    </section>
  )
}

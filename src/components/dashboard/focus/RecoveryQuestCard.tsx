'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'

interface Quest {
  subject: string
  chapterLabel: string
  bonusPoints: number
}

const dismissStorageKey = (userId: string) => `anaxly.dismissedRecoveryQuest.${userId}`

/** Shows only while a missed class can still be recovered (48h window). */
export function RecoveryQuestCard({ userId }: { userId: string }) {
  const [quest, setQuest] = useState<Quest | null>(null)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  const questKey = quest ? `${quest.subject}::${quest.chapterLabel}` : null

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        setDismissedKey(window.sessionStorage.getItem(dismissStorageKey(userId)))
      } catch {}
    }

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
      if (!cancelled && j?.me) setQuest(j?.me?.activeRecoveryQuest || null)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!quest || (questKey && dismissedKey === questKey)) return null

  const handleDismiss = () => {
    if (!questKey) return
    setDismissedKey(questKey)
    try {
      window.sessionStorage.setItem(dismissStorageKey(userId), questKey)
    } catch {}
  }

  return (
    <section
      aria-label="Recovery Quest"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)]/55 p-4"
    >
      <p className="min-w-0 flex-1 text-sm text-ink-primary">
        <span className="font-semibold text-[var(--tone-amber-ink)]">Recover +{quest.bonusPoints} Focus Points.</span>{' '}
        Finish your missed {quest.subject} class ({quest.chapterLabel}) and score 75% or more on its quiz within 48 hours.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href={`/dashboard/${userId}/schedule`}
          className="inline-flex min-h-10 shrink-0 items-center rounded-lg bg-[var(--tone-navy-bg)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--tone-navy-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
        >
          Open schedule
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss recovery quest"
          title="Dismiss"
          className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--tone-amber-border)] bg-surface/80 text-[var(--tone-amber-ink)] transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}

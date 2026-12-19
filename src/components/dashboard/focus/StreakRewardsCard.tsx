'use client'

import React, { useEffect, useState } from 'react'
import { fetchClientCached, peekClientCache, writeClientCache } from '@/lib/cache/clientApiCache'

interface MilestoneTier {
  id: string
  label: string
  minStreak: number
  tokens: number
  focusPoints: number
}

interface WeekDayItem {
  label: string
  date: string
  isToday: boolean
  isFuture: boolean
  studied: boolean
}

interface CheckinState {
  claimedToday: boolean
  streakBroken: boolean
  currentStreak: number
  longestStreak: number
  nextStreakDay: number
  daysUntilTokens: number
  todayReward: { tokens: number; focusPoints: number; label: string }
  milestones: MilestoneTier[]
  weekDays: WeekDayItem[]
  focusPoints: number
  tokenBalance: number
}

export function StreakRewardsCard({
  initialStreak,
  longestStreak: initialLongest,
}: {
  initialStreak: number
  longestStreak?: number | null
}) {
  const [state, setState] = useState<CheckinState | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const cached = peekClientCache<CheckinState>('checkin:me')
    if (cached && (cached as any)?.ok !== false) {
      setState(cached)
    }
    void fetchClientCached<CheckinState & { ok?: boolean }>({
      key: 'checkin:me',
      url: '/api/focus/daily-checkin',
      ttlMs: 60_000,
      validate: (j) => Boolean(j?.ok),
      onFresh: (j) => {
        if (!cancelled && j?.ok) setState(j)
      },
    }).then((j) => {
      if (!cancelled && j?.ok) setState(j)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const handleClaim = async () => {
    if (claiming || state?.claimedToday) return
    setClaiming(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/focus/daily-checkin', { method: 'POST' })
      const j = await res.json().catch(() => null)
      if (res.ok && j?.ok) {
        setState(j)
        writeClientCache('checkin:me', j, 60_000)
        if (j.newlyClaimed && j.awarded) {
          setStatusMsg(
            j.awarded.tokens > 0
              ? `Claimed +${j.awarded.tokens} ${j.awarded.tokens === 1 ? 'token' : 'tokens'} and +${j.awarded.focusPoints} Focus Points.`
              : `Claimed +${j.awarded.focusPoints} Focus Points for Day ${j.currentStreak}.`
          )
        }
        if (typeof j.focusPoints === 'number' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('anaxly:focus-updated', { detail: { focusPoints: j.focusPoints } }))
        }
        if (typeof j.tokenBalance === 'number' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('anaxly:tokens-updated', { detail: { balance: j.tokenBalance } }))
        }
      }
    } catch {
      setStatusMsg('Could not claim right now. Please try again.')
    } finally {
      setClaiming(false)
    }
  }

  const streak = state?.currentStreak ?? initialStreak
  const best = state?.longestStreak ?? Math.max(streak, initialLongest || 0)
  const daysUntilTokens = state?.daysUntilTokens ?? Math.max(0, 11 - Math.max(1, streak))

  return (
    <section
      aria-label="Daily streak and rewards"
      className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs space-y-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-primary-soft px-3 py-1 text-xs font-semibold text-primary tabular-nums">
              <span aria-hidden="true" className="material-symbols-outlined text-base">bolt</span>
              {streak} {streak === 1 ? 'day' : 'days'} streak
            </span>
            <span className="text-xs text-ink-muted tabular-nums">Best: {best}d</span>
            <span className="text-xs text-ink-muted">
              {daysUntilTokens === 0
                ? 'Token rewards active (Day 11+)'
                : `Tokens unlock after Day 10 (${daysUntilTokens}d left)`}
            </span>
          </div>
          <h3 className="font-editorial text-xl text-ink-primary">
            Daily check-in rewards
          </h3>
          <p className="text-sm text-ink-secondary">
            Check in every day without missing a day. Miss a day and your streak resets to 0. Days 1–10 earn Focus Points; Study Tokens unlock starting Day 11.
          </p>
        </div>

        <div className="shrink-0">
          {state?.claimedToday ? (
            <div className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border-subtle bg-canvas-soft px-4 text-sm font-medium text-accent-sage">
              <span aria-hidden="true" className="material-symbols-outlined text-lg">check_circle</span>
              <span>
                Claimed today (
                {state.todayReward.tokens > 0
                  ? `+${state.todayReward.tokens}t, +${state.todayReward.focusPoints} FP`
                  : `+${state.todayReward.focusPoints} FP`}
                )
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleClaim}
              disabled={claiming || !state}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm disabled:cursor-not-allowed disabled:opacity-55"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-lg">
                {state?.todayReward?.tokens ? 'toll' : 'bolt'}
              </span>
              <span>
                {claiming
                  ? 'Claiming…'
                  : state
                    ? state.todayReward.tokens > 0
                      ? `Claim ${state.todayReward.label}: +${state.todayReward.tokens}t & +${state.todayReward.focusPoints} FP`
                      : `Claim ${state.todayReward.label}: +${state.todayReward.focusPoints} FP`
                    : 'Loading reward…'}
              </span>
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <p role="status" aria-live="polite" className="text-xs font-medium text-accent-sage">
          {statusMsg}
        </p>
      )}

      {/* Streak Milestone Ladder: Days 1-10 Focus Points -> Day 11+ Token Rewards */}
      {state?.milestones && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {state.milestones.map((tier, idx) => {
            const nextMin = state.milestones[idx + 1]?.minStreak ?? Infinity
            const isReached = streak >= nextMin
            const isCurrent = streak >= tier.minStreak && streak < nextMin
            return (
              <div
                key={tier.id}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  isCurrent
                    ? 'border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)]/70 ring-1 ring-[var(--tone-cobalt-ink)]'
                    : isReached
                      ? 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)]/45'
                      : 'border-border-subtle bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-ink-primary">{tier.label}</span>
                  {(isReached || (isCurrent && state.claimedToday)) && (
                    <span aria-hidden="true" className="material-symbols-outlined text-sm text-[var(--tone-sage-ink)]">
                      check_circle
                    </span>
                  )}
                </div>
                {tier.tokens > 0 ? (
                  <p className="mt-1 text-xs font-medium text-[var(--tone-amber-ink)] tabular-nums">
                    +{tier.tokens} {tier.tokens === 1 ? 'token' : 'tokens'}/day
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-ink-muted">Focus Points</p>
                )}
                <p className="text-[11px] text-ink-muted tabular-nums">+{tier.focusPoints} FP/day</p>
              </div>
            )
          })}
        </div>
      )}

      {/* Real Monday–Sunday Activity Row */}
      {state?.weekDays && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
          <span className="text-sm font-medium text-ink-primary">This week</span>
          <ul className="flex items-center gap-1.5" aria-label="Study days this week">
            {state.weekDays.map((d) => {
              const isSkipped = !d.studied && !d.isFuture && !d.isToday
              return (
                <li
                  key={d.date}
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold ${
                    d.studied
                      ? 'bg-accent-primary text-on-primary'
                      : isSkipped
                        ? 'border border-red-300 bg-red-50 text-red-600'
                        : d.isFuture
                          ? 'border border-border-subtle text-ink-hairline'
                          : 'border border-dashed border-border-strong text-ink-muted'
                  } ${d.isToday ? 'ring-2 ring-accent-warm ring-offset-2 ring-offset-surface' : ''}`}
                  aria-label={`${d.date}${d.isToday ? ' (today)' : ''}: ${
                    d.studied ? 'active' : isSkipped ? 'skipped' : 'upcoming'
                  }`}
                >
                  {d.studied ? (
                    <span aria-hidden="true" className="material-symbols-outlined text-base leading-none">
                      check
                    </span>
                  ) : isSkipped ? (
                    <span aria-hidden="true" className="material-symbols-outlined text-base leading-none">
                      close
                    </span>
                  ) : (
                    <span aria-hidden="true">{d.label}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

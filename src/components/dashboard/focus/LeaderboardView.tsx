'use client'

import React, { useEffect, useId, useState } from 'react'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'
import { SCHOLASTIC_TONES, type ScholasticToneKey } from '@/lib/scholasticTones'

type Mode = 'weekly' | 'all'

interface Row {
  rank: number
  displayName: string
  focusPoints: number
  weeklyFocusPoints: number
  avgTutorRating: number | null
  streakDays: number
  isMe: boolean
}

interface Payload {
  cohortLabel: string
  standing: { todayNetDelta: number; behindPrev: number; prevRank: number | null }
  me: {
    displayName: string
    rank: number
    totalPeers: number
    focusPoints: number
    weeklyFocusPoints: number
    avgTutorRating: number | null
    tutorRatingsCount: number
    streakDays: number
    activeRecoveryQuest: { subject: string; chapterLabel: string; bonusPoints: number } | null
  }
  leaderboard: Row[]
  series7d: { istDate: string; label: string; netDelta: number; studyPoints: number; penalties: number }[]
  recentRemarks: any[]
  recentEvents: { id: string; delta: number; title: string; created_at: string }[]
}

const TABS: { id: Mode; label: string }[] = [
  { id: 'weekly', label: 'This week' },
  { id: 'all', label: 'All time' },
]

export function LeaderboardView() {
  const uid = useId()
  const [mode, setMode] = useState<Mode>('weekly')
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    const key = `leaderboard:${mode}`
    const cached = peekClientCache<Payload>(key)
    if (cached) {
      setData(cached)
      setError(false)
    }

    const loadLeaderboard = (force = false) => {
      setError(false)
      void fetchClientCached<Payload>({
        key,
        url: `/api/focus/leaderboard?mode=${mode}`,
        ttlMs: 45_000,
        force,
        validate: (j) => Boolean(j?.ok && j?.me),
        onFresh: (j) => {
          if (!cancelled) {
            setData(j)
            setError(false)
          }
        },
      }).then((j) => {
        if (cancelled) return
        if (j) {
          setData(j)
          setError(false)
        } else if (!cached) {
          setError(true)
        }
      })
    }
    loadLeaderboard(false)
    const onRefresh = () => loadLeaderboard(true)
    window.addEventListener('anaxly:page-refresh', onRefresh)
    return () => {
      cancelled = true
      window.removeEventListener('anaxly:page-refresh', onRefresh)
    }
  }, [mode])

  if (error) return <p className="text-sm text-ink-muted">Could not load the leaderboard. Please refresh.</p>
  if (!data) {
    return (
      <div className="space-y-6" role="status" aria-label="Loading">
        <span className="sr-only">Loading</span>
        <div className="flex items-center justify-center py-6">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--tone-navy-border)] border-t-[var(--tone-navy-bg)]" />
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-border-subtle bg-surface p-4" />
          ))}
        </div>
        <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-4" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((r) => (
            <div key={r} className="h-11 animate-pulse rounded-xl bg-canvas-soft/75" />
          ))}
        </div>
      </div>
    )
  }

  const { me, leaderboard, series7d } = data
  const maxAbs = Math.max(10, ...series7d.map((d) => Math.abs(d.netDelta)))
  const W = 420
  const H = 120
  const step = W / Math.max(1, series7d.length - 1)
  const points = series7d
    .map((d, i) => `${(i * step).toFixed(1)},${(H / 2 - (d.netDelta / maxAbs) * (H / 2 - 12)).toFixed(1)}`)
    .join(' ')

  const stats: Array<{ label: string; value: string | number; hint: string; tone: ScholasticToneKey }> = [
    { label: 'Your rank', value: `#${me.rank}`, hint: data.standing.prevRank ? `${data.standing.behindPrev} FP behind #${data.standing.prevRank} · ${data.cohortLabel}` : `Top of ${data.cohortLabel}`, tone: 'cobalt' },
    { label: 'Focus Points', value: me.focusPoints, hint: `${data.standing.todayNetDelta >= 0 ? '+' : ''}${data.standing.todayNetDelta} today · ${me.weeklyFocusPoints} this week`, tone: 'sage' },
    { label: 'Tutor rating', value: me.avgTutorRating != null ? `${me.avgTutorRating.toFixed(1)}/10` : '--', hint: `${me.tutorRatingsCount} sessions rated`, tone: 'teal' },
    { label: 'Streak', value: `${me.streakDays}d`, hint: 'Consecutive study days', tone: 'amber' },
  ]

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Your standing">
        {stats.map((s) => {
          const t = SCHOLASTIC_TONES[s.tone]
          return (
            <div key={s.label} className={`rounded-2xl border bg-surface p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] ${t.cardBorder} ${t.topRule}`}>
              <p className="text-xs font-medium text-ink-muted">{s.label}</p>
              <p className={`mt-1 text-2xl font-semibold tabular-nums ${t.ink}`}>{s.value}</p>
              <p className="mt-0.5 text-xs text-ink-secondary">{s.hint}</p>
            </div>
          )
        })}
      </section>

      {me.activeRecoveryQuest && (
        <div className="rounded-2xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)]/55 p-4 text-sm text-ink-primary">
          <span className="font-semibold text-[var(--tone-amber-ink)]">Recovery Quest:</span> finish {me.activeRecoveryQuest.subject} ({me.activeRecoveryQuest.chapterLabel}) within 48 hours and score 75% or more to earn +{me.activeRecoveryQuest.bonusPoints} Focus Points.
        </div>
      )}

      <section className="rounded-2xl border border-border-subtle bg-surface">
        <div role="tablist" aria-label="Leaderboard period" className="flex overflow-x-auto border-b border-border-subtle px-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${uid}-tab-${t.id}`}
              aria-selected={mode === t.id}
              aria-controls={`${uid}-panel`}
              tabIndex={mode === t.id ? 0 : -1}
              onClick={() => setMode(t.id)}
              className={`relative cursor-pointer whitespace-nowrap px-4 py-3 text-sm font-medium after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                mode === t.id ? 'text-ink-primary after:bg-primary' : 'text-ink-muted after:bg-transparent hover:text-ink-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`${uid}-panel`}
          aria-labelledby={`${uid}-tab-${mode}`}
          className="focus-leaderboard-region"
          tabIndex={0}
        >
          <table className="focus-leaderboard-table">
            <caption className="sr-only">Focus Points leaderboard for {data.cohortLabel}</caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Student</th>
                <th scope="col">{mode === 'weekly' ? 'Week' : 'Points'}</th>
                <th scope="col">Rating</th>
                <th scope="col">Streak</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((r) => {
                const rankChip =
                  r.rank === 1
                    ? SCHOLASTIC_TONES.amber.chip
                    : r.rank === 2
                    ? SCHOLASTIC_TONES.cobalt.chip
                    : r.rank === 3
                    ? SCHOLASTIC_TONES.plum.chip
                    : 'border-border-subtle bg-canvas-soft text-ink-secondary'
                return (
                <tr key={r.rank} className={r.isMe ? 'is-me bg-[var(--tone-cobalt-soft)]/55' : undefined}>
                  <td data-label="Rank" className="tabular-nums">
                    <span className={`inline-flex min-w-8 items-center justify-center rounded-md border px-2 py-0.5 text-xs font-semibold ${rankChip}`}>
                      #{r.rank}
                    </span>
                  </td>
                  <th scope="row" data-label="Student">{r.displayName}{r.isMe ? ' (you)' : ''}</th>
                  <td data-label={mode === 'weekly' ? 'Week' : 'Points'} className="tabular-nums font-medium">{mode === 'weekly' ? r.weeklyFocusPoints : r.focusPoints}</td>
                  <td data-label="Rating" className="tabular-nums">{r.avgTutorRating != null ? r.avgTutorRating.toFixed(1) : '--'}</td>
                  <td data-label="Streak" className="tabular-nums">{r.streakDays}d</td>
                </tr>
                )
              })}
              {leaderboard.length === 0 && (
                <tr><td colSpan={5} className="text-ink-muted">No classmates ranked yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-border-subtle bg-surface p-5" aria-labelledby={`${uid}-traj`}>
          <h2 id={`${uid}-traj`} className="text-sm font-semibold text-ink-primary">Last 7 days</h2>
          <svg viewBox={`0 0 ${W} ${H + 18}`} className="mt-3 h-auto w-full" role="img" aria-label="Daily net Focus Points over the last seven days">
            <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--border-subtle)" strokeDasharray="3 3" />
            <polyline fill="none" stroke="var(--tone-cobalt-ink)" strokeWidth="2.5" strokeLinejoin="round" points={points} />
            {series7d.map((d, i) => {
              const cx = i * step
              const cy = H / 2 - (d.netDelta / maxAbs) * (H / 2 - 12)
              return (
                <g key={d.istDate}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r="3.2"
                    fill={d.netDelta >= 0 ? 'var(--tone-sage-ink)' : 'var(--destructive)'}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                  <text x={cx} y={H + 14} textAnchor={i === 0 ? 'start' : i === series7d.length - 1 ? 'end' : 'middle'} className="fill-current text-ink-muted" fontSize="11">{d.label}</text>
                </g>
              )
            })}
          </svg>
        </section>

        <section className="rounded-2xl border border-border-subtle bg-surface p-5" aria-labelledby={`${uid}-rem`}>
          <h2 id={`${uid}-rem`} className="text-sm font-semibold text-ink-primary">Tutor remarks</h2>
          <ul className="mt-3 space-y-3">
            {data.recentRemarks.length === 0 && <li className="text-sm text-ink-muted">Remarks appear after you finish a class.</li>}
            {data.recentRemarks.slice(0, 4).map((r: any) => (
              <li key={r.id} className="text-sm text-ink-primary flex items-start gap-2">
                <span className="shrink-0 rounded-md border border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--tone-sage-ink)]">
                  {r.tutor_rating}/10
                </span>
                <span>{r.tutor_remark}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rounded-2xl border border-border-subtle bg-surface p-5" aria-labelledby={`${uid}-ledger`}>
        <h2 id={`${uid}-ledger`} className="text-sm font-semibold text-ink-primary">Focus ledger</h2>
        <ul className="mt-3 divide-y divide-border-subtle">
          {data.recentEvents.length === 0 && <li className="py-2 text-sm text-ink-muted">No Focus Point changes yet.</li>}
          {data.recentEvents.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate text-ink-primary">{e.title}</span>
              <span className={`shrink-0 font-medium tabular-nums ${e.delta >= 0 ? 'text-accent-sage' : 'text-red-700'}`}>{e.delta >= 0 ? `+${e.delta}` : e.delta}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

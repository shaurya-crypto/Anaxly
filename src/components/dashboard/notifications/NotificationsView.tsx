'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  ArrowRight,
  Bell,
  CheckCheck,
  ChevronDown,
  Coins,
  FileCheck2,
  Lightbulb,
  Mail,
  MessageSquareQuote,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react'
import {
  computeNotificationCounts,
  formatISTDateTime,
  formatTimeAgo,
  sortNotifications,
  type NotificationCategory,
  type NotificationFilterId,
  type NotificationItem,
  type NotificationsFeedPayload,
  type NotificationsSummary,
} from '@/lib/notifications/notificationTypes'
import { fetchClientCached, peekClientCache } from '@/lib/cache/clientApiCache'
import { NotificationsEmptyIllustration } from './NotificationsEmptyIllustration'

const READ_STORAGE_PREFIX = 'anaxly_notif_read_'
const LB_SNAPSHOT_PREFIX = 'anaxly_lb_snapshot_'

interface CategoryMeta {
  label: string
  icon: React.ElementType
  iconBg: string
  iconTone: string
}

const CATEGORY_META: Record<NotificationCategory, CategoryMeta> = {
  focus_drop: {
    label: 'Focus drop',
    icon: TrendingDown,
    iconBg: 'bg-red-50 border-red-200',
    iconTone: 'text-red-700',
  },
  leaderboard: {
    label: 'Leaderboard',
    icon: Trophy,
    iconBg: 'bg-amber-50 border-amber-200',
    iconTone: 'text-amber-800',
  },
  token_usage: {
    label: 'Tokens',
    icon: Coins,
    iconBg: 'bg-accent-primary-soft border-accent-primary-border',
    iconTone: 'text-primary',
  },
  parent_alert: {
    label: 'Parent alert',
    icon: Mail,
    iconBg: 'bg-accent-warm-soft border-accent-warm-border',
    iconTone: 'text-accent-warm-hover',
  },
  tutor_remark: {
    label: 'Tutor remark',
    icon: MessageSquareQuote,
    iconBg: 'bg-accent-sage-soft border-accent-sage-border',
    iconTone: 'text-accent-sage',
  },
  exam_score: {
    label: 'Exam score',
    icon: FileCheck2,
    iconBg: 'bg-accent-primary-soft border-accent-primary-border',
    iconTone: 'text-primary',
  },
  tip: {
    label: 'Study tip',
    icon: Lightbulb,
    iconBg: 'bg-amber-50 border-amber-200',
    iconTone: 'text-amber-800',
  },
  focus_gain: {
    label: 'Focus earned',
    icon: TrendingUp,
    iconBg: 'bg-accent-sage-soft border-accent-sage-border',
    iconTone: 'text-accent-sage',
  },
}

const FILTER_TABS: { id: NotificationFilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'focus_drop', label: 'Focus drops' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'token_usage', label: 'Tokens' },
  { id: 'parent_alert', label: 'Parent alerts' },
  { id: 'tutor_remark', label: 'Tutor remarks' },
  { id: 'exam_score', label: 'Exam scores' },
  { id: 'tip', label: 'Tips' },
  { id: 'focus_gain', label: 'Focus gains' },
]

function readStoredIds(userId: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(`${READ_STORAGE_PREFIX}${userId}`)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set()
  } catch {
    return new Set()
  }
}

function writeStoredIds(userId: string, ids: Set<string>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${READ_STORAGE_PREFIX}${userId}`, JSON.stringify(Array.from(ids).slice(-250)))
  } catch {}
}

export function dispatchNotificationsUnreadSync(
  unreadCount: number,
  hasFocusDrop: boolean,
  summary?: NotificationsSummary | null
) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent('anaxly:notifications-updated', {
      detail: { unreadCount, hasFocusDrop, ...(summary ? { summary } : {}) },
    })
  )
}

function isSameISTDay(iso: string, todayIst: string): boolean {
  const ts = new Date(iso).getTime()
  if (!Number.isFinite(ts) || ts <= 0) return false
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ts))
  return formatted === todayIst
}

function NotificationExpandedReason({ item }: { item: NotificationItem }) {
  return (
    <div className="space-y-3 border-t border-border-subtle/70 bg-canvas-soft/45 px-4 py-4 sm:px-6">
      <div
        className={`rounded-xl border p-3.5 space-y-1 ${
          item.severity === 'alert'
            ? 'border-red-200 bg-red-50/75'
            : item.severity === 'warning'
              ? 'border-amber-200 bg-amber-50/65'
              : 'border-border-subtle bg-surface'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-ink-primary">{item.reasonHeadline}</p>
          <span className="text-[11px] text-ink-muted tabular-nums" suppressHydrationWarning>
            {formatISTDateTime(item.timestamp)}
          </span>
        </div>
        <p className="text-sm leading-relaxed text-ink-secondary">{item.reasonExplanation}</p>
      </div>

      {item.details.length > 0 && (
        <div className="grid grid-cols-1 gap-2 rounded-xl border border-border-subtle bg-surface p-3 sm:grid-cols-2">
          {item.details.map((row, idx) => {
            const valTone =
              row.tone === 'danger'
                ? 'text-red-700 font-semibold'
                : row.tone === 'success'
                  ? 'text-accent-sage font-semibold'
                  : row.tone === 'warning'
                    ? 'text-amber-800 font-semibold'
                    : 'text-ink-primary font-medium'
            return (
              <div key={`${row.label}-${idx}`} className="flex items-baseline justify-between gap-3 px-1 py-0.5 text-xs">
                <span className="shrink-0 text-ink-muted">{row.label}</span>
                <span className={`min-w-0 text-right tabular-nums break-words ${valTone}`}>{row.value}</span>
              </div>
            )
          })}
        </div>
      )}

      {item.bullets && item.bullets.length > 0 && (
        <ul className="space-y-1.5 rounded-xl border border-border-subtle bg-surface px-3.5 py-3 text-xs leading-relaxed text-ink-secondary">
          {item.bullets.map((b, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-warm" aria-hidden="true" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}

      {item.actionHref && item.actionLabel && (
        <div className="flex justify-end pt-0.5">
          <Link
            href={item.actionHref}
            className="group inline-flex min-h-9 items-center gap-2 rounded-full bg-accent-primary py-1.5 pl-4 pr-2 text-xs font-semibold text-on-primary transition-[background-color,transform] duration-200 ease-smooth hover:bg-accent-primary-hover active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2"
          >
            <span>{item.actionLabel}</span>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 transition-transform duration-200 ease-smooth group-hover:translate-x-0.5">
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>
        </div>
      )}
    </div>
  )
}

export function NotificationsView({ userId }: { userId: string }) {
  const prefersReducedMotion = useReducedMotion()
  const [payload, setPayload] = useState<NotificationsFeedPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<NotificationFilterId>('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set())
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [inspectedInUnreadId, setInspectedInUnreadId] = useState<string | null>(null)
  const [rankShiftItem, setRankShiftItem] = useState<NotificationItem | null>(null)

  useEffect(() => {
    setReadIds(readStoredIds(userId))
  }, [userId])

  const applyNotificationPayload = useCallback(
    (json: NotificationsFeedPayload) => {
      setPayload(json)
      try {
        const snapKey = `${LB_SNAPSHOT_PREFIX}${userId}`
        const rawPrev = window.localStorage.getItem(snapKey)
        const currentRank = json.summary.rank
        const nowIso = new Date().toISOString()
        let nextShiftAt: string | null = null
        if (rawPrev) {
          const prev = JSON.parse(rawPrev)
          if (typeof prev?.rank === 'number' && currentRank > prev.rank) {
            const stableShiftAt =
              typeof prev?.shiftAt === 'string' && prev?.shiftTo === currentRank
                ? prev.shiftAt
                : nowIso
            nextShiftAt = stableShiftAt
            const topAhead = json.items.find((i) => i.category === 'leaderboard')
            setRankShiftItem({
              id: `lb:rank-shift:${prev.rank}-to-${currentRank}`,
              category: 'leaderboard',
              severity: 'warning',
              title: `Someone surpassed you on the leaderboard (#${prev.rank} → #${currentRank})`,
              summary: `${json.summary.cohortLabel} · Moved from #${prev.rank} to #${currentRank}`,
              timestamp: stableShiftAt,
              deltaLabel: `#${prev.rank} → #${currentRank}`,
              reasonHeadline: 'Classmate overtook your leaderboard spot',
              reasonExplanation: topAhead
                ? `Since your last visit, your standing in ${json.summary.cohortLabel} shifted from #${prev.rank} to #${currentRank}. ${topAhead.reasonExplanation}`
                : `Since your last visit, your standing in ${json.summary.cohortLabel} shifted from #${prev.rank} to #${currentRank} (${json.summary.weeklyFocusPoints} weekly FP).`,
              details: [
                { label: 'Previous rank', value: `#${prev.rank}` },
                { label: 'Current rank', value: `#${currentRank}`, tone: 'warning' },
                { label: 'Weekly Focus Points', value: String(json.summary.weeklyFocusPoints) },
                { label: 'Cohort', value: json.summary.cohortLabel },
              ],
              bullets: [
                'Complete a focused live class (+12–20 FP) or score 80%+ on a practice paper (+15 FP) to climb back up.',
              ],
              actionLabel: 'Open leaderboard',
              actionHref: `/dashboard/${userId}/leaderboard`,
            })
          }
        }
        window.localStorage.setItem(
          snapKey,
          JSON.stringify({
            rank: currentRank,
            weeklyFp: json.summary.weeklyFocusPoints,
            at: Date.now(),
            ...(nextShiftAt ? { shiftAt: nextShiftAt, shiftTo: currentRank } : {}),
          })
        )
      } catch {}
    },
    [userId]
  )

  const loadFeed = useCallback(
    async (force = false) => {
      const cacheKey = `notif:${userId}`
      const cached = !force ? peekClientCache<NotificationsFeedPayload>(cacheKey) : null
      if (cached?.ok && Array.isArray(cached.items)) {
        applyNotificationPayload(cached)
        setLoading(false)
      } else {
        setLoading(true)
      }
      setError(null)
      try {
        const json = await fetchClientCached<NotificationsFeedPayload>({
          key: cacheKey,
          url: '/api/notifications',
          ttlMs: 45_000,
          force,
          validate: (j) => Boolean(j?.ok && Array.isArray(j.items)),
          onFresh: applyNotificationPayload,
        })
        if (!json?.ok) {
          if (!cached) {
            throw new Error('Could not load notifications.')
          }
          return
        }
        applyNotificationPayload(json)
      } catch (e: any) {
        if (!cached) {
          setError(e?.message || 'Unable to load notifications right now.')
        }
      } finally {
        setLoading(false)
      }
    },
    [userId, applyNotificationPayload]
  )

  useEffect(() => {
    void loadFeed(false)
    const onRefresh = () => void loadFeed(true)
    window.addEventListener('anaxly:page-refresh', onRefresh)
    return () => window.removeEventListener('anaxly:page-refresh', onRefresh)
  }, [loadFeed])

  const allItems = useMemo(() => {
    const base = payload?.items || []
    if (!rankShiftItem) return base
    const withoutDup = base.filter((i) => i.id !== rankShiftItem.id)
    return sortNotifications([rankShiftItem, ...withoutDup])
  }, [payload?.items, rankShiftItem])

  useEffect(() => {
    if (!payload) return
    const unread = allItems.filter((item) => !readIds.has(item.id))
    const hasUnreadDrop = unread.some((item) => item.category === 'focus_drop')
    dispatchNotificationsUnreadSync(unread.length, hasUnreadDrop, payload.summary)
  }, [payload, allItems, readIds])

  const filteredItems = useMemo(() => {
    return allItems.filter((item) => {
      if (filter !== 'all' && item.category !== filter) return false
      if (unreadOnly && readIds.has(item.id) && item.id !== inspectedInUnreadId) return false
      return true
    })
  }, [allItems, filter, unreadOnly, readIds, inspectedInUnreadId])

  const handleToggleItem = (item: NotificationItem) => {
    setExpandedId((prev) => (prev === item.id ? null : item.id))
    if (unreadOnly) setInspectedInUnreadId(item.id)
    if (!readIds.has(item.id)) {
      const next = new Set(readIds)
      next.add(item.id)
      setReadIds(next)
      writeStoredIds(userId, next)
    }
  }

  const handleMarkAllRead = () => {
    setInspectedInUnreadId(null)
    const next = new Set(readIds)
    for (const item of allItems) next.add(item.id)
    setReadIds(next)
    writeStoredIds(userId, next)
  }

  const unreadCount = useMemo(
    () => allItems.filter((item) => !readIds.has(item.id)).length,
    [allItems, readIds]
  )

  const todayIst = useMemo(
    () =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date()),
    []
  )

  const todayItems = useMemo(
    () => filteredItems.filter((i) => isSameISTDay(i.timestamp, todayIst)),
    [filteredItems, todayIst]
  )
  const earlierItems = useMemo(
    () => filteredItems.filter((i) => !isSameISTDay(i.timestamp, todayIst)),
    [filteredItems, todayIst]
  )

  const counts = useMemo(
    () => (allItems.length > 0 ? computeNotificationCounts(allItems) : payload?.counts),
    [allItems, payload?.counts]
  )

  const renderFeedGroup = (heading: string, groupItems: NotificationItem[]) => {
    if (groupItems.length === 0) return null
    return (
      <section aria-label={heading} className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold text-ink-muted">{heading}</h2>
          <span className="text-xs text-ink-muted tabular-nums">{groupItems.length}</span>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface divide-y divide-border-subtle">
          {groupItems.map((item) => {
            const meta = CATEGORY_META[item.category]
            const Icon = meta.icon
            const isExpanded = expandedId === item.id
            const isUnread = !readIds.has(item.id)
            const isDrop = item.category === 'focus_drop'

            const deltaChipClass =
              item.severity === 'alert'
                ? 'border-red-200 bg-red-50 text-red-700'
                : item.severity === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : item.severity === 'positive'
                    ? 'border-accent-sage-border bg-accent-sage-soft text-accent-sage'
                    : 'border-border-subtle bg-canvas-soft text-ink-secondary'

            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => handleToggleItem(item)}
                  aria-expanded={isExpanded}
                  className={`group relative flex w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-warm sm:px-5 ${
                    isExpanded
                      ? 'bg-accent-primary-soft/40'
                      : isDrop && isUnread
                        ? 'bg-red-50/35 hover:bg-red-50/60'
                        : 'hover:bg-canvas-soft/65'
                  }`}
                >
                  {/* Circular Instagram-style Avatar Icon + Unread Dot */}
                  <div className="relative shrink-0">
                    <span
                      className={`flex h-11 w-11 items-center justify-center rounded-full border ${meta.iconBg} ${meta.iconTone}`}
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    {isUnread && (
                      <span
                        aria-label="Unread"
                        className={`absolute -left-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface ${
                          isDrop ? 'bg-red-600' : 'bg-accent-warm'
                        }`}
                      />
                    )}
                  </div>

                  {/* Instagram-style single-line / crisp two-line activity text */}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug text-ink-primary">
                      <span className={isUnread ? 'font-semibold' : 'font-medium'}>{item.title}</span>{' '}
                      <span className="text-ink-secondary font-normal">{item.summary}</span>{' '}
                      <span className="text-xs text-ink-muted tabular-nums" suppressHydrationWarning>
                        {formatTimeAgo(item.timestamp)}
                      </span>
                    </p>
                  </div>

                  {/* Outcome Delta Chip & Expand Chevron */}
                  <div className="flex shrink-0 items-center gap-2">
                    {item.deltaLabel && (
                      <span
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums ${deltaChipClass}`}
                      >
                        {item.deltaLabel}
                      </span>
                    )}
                    <ChevronDown
                      className={`h-4 w-4 text-ink-muted transition-transform duration-200 ${
                        isExpanded ? 'rotate-180 text-ink-primary' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.2, ease: [0.32, 0.72, 0, 1] }
                      }
                      className="overflow-hidden"
                    >
                      <NotificationExpandedReason item={item} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <div className="w-full space-y-5">
      {/* Compact Instagram-style Filter Bar & Read Controls */}
      <section aria-label="Notification filters" className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filter notifications by category"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
        >
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id
            const count = counts?.[tab.id] ?? 0
            const isDropTab = tab.id === 'focus_drop' && count > 0
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilter(tab.id)
                  setInspectedInUnreadId(null)
                  setExpandedId(null)
                }}
                className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                  active
                    ? 'border-accent-primary bg-accent-primary text-on-primary'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
                }`}
              >
                <span>{tab.label}</span>
                {count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none ${
                      active
                        ? 'bg-white/20 text-white'
                        : isDropTab
                          ? 'bg-red-100 text-red-700'
                          : 'bg-canvas-soft text-ink-muted'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={unreadOnly}
            onClick={() => {
              setUnreadOnly((prev) => !prev)
              setInspectedInUnreadId(null)
            }}
            className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
              unreadOnly
                ? 'border-accent-primary bg-accent-primary-soft text-primary'
                : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
            }`}
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Unread ({unreadCount})</span>
          </button>

          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={handleMarkAllRead}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:bg-canvas-soft hover:text-ink-primary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mark all read</span>
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadFeed()}
            className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
          >
            Try again
          </button>
        </div>
      )}

      {loading && !payload ? (
        <div className="space-y-3" aria-label="Loading notifications">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-[68px] animate-pulse rounded-2xl border border-border-subtle bg-surface" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <section
          aria-label="Empty notifications"
          className="rounded-[24px] border border-border-subtle bg-canvas-soft/75 p-1.5"
        >
          <div className="flex flex-col items-center justify-center rounded-[18px] border border-border-subtle/80 bg-surface px-6 py-10 text-center sm:px-10 sm:py-14">
            <NotificationsEmptyIllustration
              title={unreadOnly ? 'No unread notifications' : filter === 'all' ? 'You are all caught up' : `No ${FILTER_TABS.find((t) => t.id === filter)?.label.toLowerCase()} yet`}
              subtitle="When Focus Points change, classmates move on the leaderboard, tokens are spent, or your tutor leaves remarks, they will appear here."
            />

            <div className="mt-6 max-w-md space-y-2">
              <h2 className="font-editorial text-2xl text-ink-primary">
                {unreadOnly
                  ? 'Zero unread alerts'
                  : filter === 'all'
                    ? 'You’re all caught up'
                    : `No ${FILTER_TABS.find((t) => t.id === filter)?.label.toLowerCase()} right now`}
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary">
                {unreadOnly
                  ? 'You have reviewed every recent notification. Switch back to view your full activity history.'
                  : filter !== 'all'
                    ? 'Nothing has been logged in this category yet. Check all notifications or start a study session.'
                    : 'Your Focus Point ledger, token activity, parent updates, exam scores, and tutor remarks will appear here as you study.'}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {(filter !== 'all' || unreadOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all')
                    setUnreadOnly(false)
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-accent-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors hover:bg-accent-primary-hover active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                >
                  <span>Show all notifications</span>
                </button>
              )}
              <Link
                href={`/dashboard/${userId}/schedule`}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border-subtle bg-surface px-5 py-2.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              >
                <span>Open study schedule</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {renderFeedGroup('Today', todayItems)}
          {renderFeedGroup('Earlier', earlierItems)}
        </div>
      )}
    </div>
  )
}

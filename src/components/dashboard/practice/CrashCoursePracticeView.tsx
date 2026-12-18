'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { DashCard, SectionHeader } from '../primitives'
import type { StudyPlanData } from '../StudyPlannerCard'
import type { ModuleCandidate } from '@/lib/schedule/crashCourseSchedule'
import {
  CanonicalToolSlug,
  PersistedToolArtifact,
  getArtifactOpenHref,
  getToolHref,
  listPersistedToolArtifacts,
} from '@/lib/tools/toolsCatalog'
import type { ProgramEntitlementSummary } from '@/lib/programAccess'
import {
  fetchClientCached,
  invalidateClientCache,
  peekClientCache,
} from '@/lib/cache/clientApiCache'

interface CurriculumLite {
  id: string
  title: string
  category?: string | null
}

interface CrashCoursePracticeViewProps {
  userId: string
  classLevel?: string | null
  stream?: string | null
  studyPlan?: StudyPlanData | null
  candidates: ModuleCandidate[]
  curriculums?: CurriculumLite[]
  activeModuleId?: string | null
  entitlement?: ProgramEntitlementSummary | null
}

interface WeeklyTestItem {
  examKey: string
  weekNumber: number
  dayNumber: number
  scheduledDate: string
  isFinalMock: boolean
  isSubjectMock?: boolean
  targetSubject?: string | null
  title: string
  subjects: string[]
  chapters: Array<{ subject: string; chapterLabel: string; chapterNumber: number }>
  totalQuestions: number
  totalMarks: number
  durationMinutes: number
  ready: boolean
  status: string
  solved: boolean
  inProgress: boolean
  scorePercent: number | null
  earnedMarks: number | null
  submittedAt: string | null
}

interface UpcomingWeeklyTest {
  examKey: string
  weekNumber: number
  dayNumber: number
  scheduledDate: string
  isFinalMock: boolean
  isSubjectMock?: boolean
  targetSubject?: string | null
  subjects: string[]
  chapters: Array<{ subject: string; chapterLabel: string; chapterNumber: number }>
  totalQuestions: number
  durationMinutes: number
}

type PracticeFilter = 'all' | 'weekly-tests' | 'generated' | 'questions'

const TOOL_PRACTICE_SLUGS: CanonicalToolSlug[] = [
  'practice-paper',
  'quick-practice-cards',
  'mock-test',
]

function subjectToneClasses(subject?: string | null): string {
  const s = (subject || '').toLowerCase()
  if (s.includes('chem')) {
    return 'border-[var(--tone-plum-border)] bg-[var(--tone-plum-soft)] text-[var(--tone-plum-ink)]'
  }
  if (s.includes('bio') || s.includes('sci')) {
    return 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]'
  }
  if (s.includes('econ') || s.includes('acc') || s.includes('bus') || s.includes('comm')) {
    return 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]'
  }
  return 'border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)]'
}

function toolToneStyle(slug: CanonicalToolSlug): { badge: string; shell: string; label: string } {
  if (slug === 'quick-practice-cards') {
    return {
      badge: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]',
      shell: 'border-[var(--tone-amber-border)]/70 bg-[var(--tone-amber-soft)]/35',
      label: 'Quick practice cards',
    }
  }
  if (slug === 'mock-test') {
    return {
      badge: 'border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)] text-[var(--tone-navy-ink)]',
      shell: 'border-[var(--tone-navy-border)]/75 bg-[var(--tone-navy-soft)]/45',
      label: 'Mock test',
    }
  }
  return {
    badge: 'border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)]',
    shell: 'border-[var(--tone-cobalt-border)]/75 bg-[var(--tone-cobalt-soft)]/40',
    label: 'Practice paper',
  }
}

function summarizeArtifactCount(item: PersistedToolArtifact): string | null {
  const p = item.payload || {}
  if (item.toolSlug === 'quick-practice-cards' && Array.isArray(p.cards)) {
    return `${p.cards.length} ${p.cards.length === 1 ? 'question' : 'questions'}`
  }
  if (Array.isArray(p.sections)) {
    const qCount = p.sections.reduce(
      (sum: number, sec: any) => sum + (Array.isArray(sec?.questions) ? sec.questions.length : 0),
      0
    )
    const marks = Number(p.totalMarks || p.total_marks || 0)
    const parts: string[] = []
    if (qCount > 0) parts.push(`${qCount} questions`)
    if (marks > 0) parts.push(`${marks} marks`)
    return parts.length > 0 ? parts.join(' / ') : null
  }
  return null
}

function shortDate(iso: string) {
  const dt = new Date(`${iso}T12:00:00+05:30`)
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(dt)
}

export function CrashCoursePracticeView({
  userId,
  activeModuleId,
}: CrashCoursePracticeViewProps) {
  const [filter, setFilter] = useState<PracticeFilter>('all')
  const [weeklyTests, setWeeklyTests] = useState<WeeklyTestItem[]>([])
  const [upcomingWeekly, setUpcomingWeekly] = useState<UpcomingWeeklyTest | null>(null)
  const [loadingWeekly, setLoadingWeekly] = useState(true)
  const [ensuringKey, setEnsuringKey] = useState<string | null>(null)

  const [generatedArtifacts, setGeneratedArtifacts] = useState<PersistedToolArtifact[]>([])
  const [loadingGenerated, setLoadingGenerated] = useState(true)

  useEffect(() => {
    let cancelled = false
    const weeklyCacheKey = `practice:weekly:${userId}`
    const artifactsCacheKey = `practice:artifacts:${userId}`

    const mergeArtifacts = (
      remote: PersistedToolArtifact[],
      localItems: PersistedToolArtifact[]
    ) => {
      const byId = new Map<string, PersistedToolArtifact>()
      for (const item of remote) {
        if (item?.id) byId.set(item.id, item)
      }
      for (const item of localItems) {
        if (item?.id && !byId.has(item.id)) byId.set(item.id, item)
      }
      return Array.from(byId.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      )
    }

    const loadAll = (force = false) => {
      const cachedWeekly = !force ? peekClientCache<any>(weeklyCacheKey) : null
      if (cachedWeekly) {
        setWeeklyTests(Array.isArray(cachedWeekly.tests) ? cachedWeekly.tests : [])
        setUpcomingWeekly(cachedWeekly.upcomingTest || null)
        setLoadingWeekly(false)
      } else if (!force) {
        setLoadingWeekly(true)
      }

      const localItems = TOOL_PRACTICE_SLUGS.flatMap((slug) =>
        listPersistedToolArtifacts(userId, slug)
      )
      const cachedArts = !force ? peekClientCache<any>(artifactsCacheKey) : null
      if (cachedArts && Array.isArray(cachedArts.artifacts)) {
        setGeneratedArtifacts(mergeArtifacts(cachedArts.artifacts, localItems))
        setLoadingGenerated(false)
      } else if (!force) {
        setLoadingGenerated(true)
      }

      void fetchClientCached<any>({
        key: weeklyCacheKey,
        url: '/api/practice/weekly-tests',
        ttlMs: 60_000,
        force,
        validate: (j) => Boolean(j && Array.isArray(j.tests)),
        onFresh: (json) => {
          if (cancelled) return
          setWeeklyTests(Array.isArray(json?.tests) ? json.tests : [])
          setUpcomingWeekly(json?.upcomingTest || null)
        },
      })
        .then((json) => {
          if (cancelled) return
          if (json) {
            setWeeklyTests(Array.isArray(json.tests) ? json.tests : [])
            setUpcomingWeekly(json.upcomingTest || null)
          } else if (!cachedWeekly) {
            setWeeklyTests([])
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingWeekly(false)
            setEnsuringKey(null)
          }
        })

      void fetchClientCached<any>({
        key: artifactsCacheKey,
        url: `/api/tools/artifacts?toolSlugs=${encodeURIComponent(TOOL_PRACTICE_SLUGS.join(','))}&includeSolved=1&limit=60`,
        ttlMs: 60_000,
        force,
        validate: (j) => Boolean(j && Array.isArray(j.artifacts)),
        onFresh: (json) => {
          if (!cancelled && Array.isArray(json?.artifacts)) {
            setGeneratedArtifacts(mergeArtifacts(json.artifacts, localItems))
          }
        },
      })
        .then((json) => {
          if (cancelled) return
          if (json && Array.isArray(json.artifacts)) {
            setGeneratedArtifacts(mergeArtifacts(json.artifacts, localItems))
          } else if (!cachedArts) {
            setGeneratedArtifacts(mergeArtifacts([], localItems))
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingGenerated(false)
        })
    }

    loadAll(false)
    const onRefresh = () => loadAll(true)
    window.addEventListener('anaxly:page-refresh', onRefresh)
    return () => {
      cancelled = true
      window.removeEventListener('anaxly:page-refresh', onRefresh)
    }
  }, [userId])

  const handlePrepareWeeklyTest = async (examKey: string) => {
    setEnsuringKey(examKey)
    invalidateClientCache(`practice:weekly:${userId}`)
    try {
      const json = await fetchClientCached<any>({
        key: `practice:weekly:${userId}`,
        url: `/api/practice/weekly-tests?ensureKey=${encodeURIComponent(examKey)}`,
        ttlMs: 60_000,
        force: true,
        validate: (j) => Boolean(j && Array.isArray(j.tests)),
      })
      if (json) {
        setWeeklyTests(Array.isArray(json.tests) ? json.tests : [])
        setUpcomingWeekly(json.upcomingTest || null)
      }
    } finally {
      setEnsuringKey(null)
    }
  }

  const unsolvedWeeklyCount = weeklyTests.filter((t) => !t.solved).length

  return (
    <div className="space-y-10">
      {/* Top Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--tone-navy-border)]/70 bg-[var(--tone-navy-soft)]/55 p-1.5"
          role="group"
          aria-label="Filter practice items"
        >
          {(
            [
              {
                id: 'all',
                label: 'All practice',
                badge: unsolvedWeeklyCount + generatedArtifacts.length,
              },
              { id: 'weekly-tests', label: 'Weekly tests', badge: weeklyTests.length },
              {
                id: 'generated',
                label: 'Generated via tools',
                badge: generatedArtifacts.length,
              },
              { id: 'questions', label: 'Chapter generators', badge: 3 },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(tab.id)}
                className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl px-3.5 py-1.5 text-sm font-medium transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                  active
                    ? 'bg-[var(--tone-navy-bg)] text-white shadow-xs'
                    : 'text-[var(--tone-navy-ink)] hover:bg-surface/80'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${
                    active
                      ? 'bg-white/18 text-white'
                      : 'border border-[var(--tone-navy-border)] bg-surface text-ink-secondary'
                  }`}
                >
                  {tab.badge}
                </span>
              </button>
            )
          })}
        </div>

        <Link
          href={getToolHref(userId, 'practice-paper')}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--tone-navy-bg)] px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-[var(--tone-navy-surface)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-lg">
            description
          </span>
          <span>Generate chapter paper</span>
        </Link>
      </div>

      {/* SECTION 1: WEEKLY COMBINED TESTS (generated at 3:00 AM IST on test days from the week's chapters) */}
      {(filter === 'all' || filter === 'weekly-tests') && (
        <section aria-labelledby="weekly-tests-heading" className="space-y-4">
          <SectionHeader
            title={<span id="weekly-tests-heading">Weekly combined tests</span>}
          />

          {loadingWeekly ? (
            <div className="rounded-2xl border border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)]/50 p-1.5">
              <div className="flex items-center justify-center rounded-xl bg-surface py-12">
                <div
                  role="status"
                  aria-label="Loading weekly tests"
                  className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--tone-navy-border)] border-t-[var(--tone-navy-bg)]"
                >
                  <span className="sr-only">Loading</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {weeklyTests.length > 0 && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {weeklyTests.map((t) => {
                    const isPreparing = ensuringKey === t.examKey
                    return (
                      <div
                        key={t.examKey}
                        className={`rounded-2xl border p-1.5 transition-colors ${
                          t.solved
                            ? 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)]/60'
                            : 'border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)]/70'
                        }`}
                      >
                        <div className="flex h-full flex-col justify-between gap-4 rounded-xl bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded-md border border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)] px-2.5 py-0.5 font-semibold tabular-nums text-[var(--tone-navy-ink)]">
                                  {t.isSubjectMock ? '80-Mark Mock · 3 Hr' : `Week ${t.weekNumber} · 1 Hr`}
                                </span>
                                <span className="rounded-md border border-border-subtle bg-canvas-soft px-2 py-0.5 tabular-nums text-ink-secondary">
                                  {shortDate(t.scheduledDate)}
                                </span>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                                  t.solved
                                    ? 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]'
                                    : t.inProgress
                                      ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]'
                                      : t.ready
                                        ? 'border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)]'
                                        : 'border-border-subtle bg-canvas-soft text-ink-secondary'
                                }`}
                              >
                                {t.solved && (
                                  <span
                                    aria-hidden="true"
                                    className="material-symbols-outlined text-[13px]"
                                  >
                                    check_circle
                                  </span>
                                )}
                                <span>
                                  {t.solved
                                    ? t.scorePercent != null
                                      ? `Solved (${t.scorePercent}%)`
                                      : 'Solved'
                                    : t.inProgress
                                      ? 'In progress'
                                      : t.ready
                                        ? 'Ready'
                                        : 'Queued'}
                                </span>
                              </span>
                            </div>

                            <div className="space-y-1">
                              <h3 className="font-editorial text-lg text-ink-primary">
                                {t.title}
                              </h3>
                              <p className="text-xs text-ink-secondary tabular-nums">
                                {t.totalQuestions} exam questions, {t.totalMarks} marks, {t.durationMinutes} min
                              </p>
                            </div>

                            {t.chapters.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {t.chapters.slice(0, 6).map((ch, i) => (
                                  <span
                                    key={`${ch.subject}-${i}`}
                                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${subjectToneClasses(
                                      ch.subject
                                    )}`}
                                  >
                                    {ch.subject}: {ch.chapterLabel}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between border-t border-border-subtle pt-3">
                            <span className="text-xs text-ink-muted">
                              {t.solved
                                ? 'Score saved to your progress'
                                : 'Combined from all chapters taught this week'}
                            </span>
                            {t.ready ? (
                              <Link
                                href={`/dashboard/${userId}/exam/${encodeURIComponent(t.examKey)}`}
                                prefetch={false}
                                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                                  t.solved
                                    ? 'bg-[var(--tone-sage-ink)] hover:opacity-90'
                                    : 'bg-[var(--tone-navy-bg)] hover:bg-[var(--tone-navy-surface)]'
                                }`}
                              >
                                <span>
                                  {t.solved
                                    ? 'Review answers'
                                    : t.inProgress
                                      ? 'Resume test'
                                      : 'Start weekly test'}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="material-symbols-outlined text-sm"
                                >
                                  arrow_forward
                                </span>
                              </Link>
                            ) : (
                              <button
                                type="button"
                                disabled={isPreparing}
                                onClick={() => handlePrepareWeeklyTest(t.examKey)}
                                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--tone-navy-bg)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--tone-navy-surface)] disabled:opacity-60"
                              >
                                <span>{isPreparing ? 'Preparing...' : 'Prepare weekly test'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Upcoming Weekly Test Focal Card (always grounded in upcoming Sunday syllabus, zero questions shown early) */}
              {upcomingWeekly && (
                <div className="rounded-2xl border border-[var(--tone-navy-border)] bg-[var(--tone-navy-soft)]/50 p-1.5">
                  <div className="rounded-xl bg-[var(--tone-navy-bg)] p-6 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-md border border-white/20 bg-white/10 px-2.5 py-0.5 font-medium tabular-nums">
                            {upcomingWeekly.isSubjectMock
                              ? `${upcomingWeekly.targetSubject || upcomingWeekly.subjects[0] || 'Subject'} · 80-Mark Board Mock`
                              : `Week ${upcomingWeekly.weekNumber} Sunday Test · Moderate–Hard`}
                          </span>
                          <span className="rounded-md border border-white/15 bg-white/8 px-2.5 py-0.5 tabular-nums text-white/90">
                            Unlocks {shortDate(upcomingWeekly.scheduledDate)}
                          </span>
                        </div>
                        <h3 className="font-editorial text-2xl text-white">
                          {upcomingWeekly.totalQuestions} mixed CBSE exam questions across this week&apos;s chapters
                        </h3>
                        <p className="max-w-2xl text-sm text-white/80">
                          Prepared automatically at 3:00 AM IST on {shortDate(upcomingWeekly.scheduledDate)} directly from the NCERT PDFs covered during the week.
                        </p>

                        {upcomingWeekly.chapters.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {upcomingWeekly.chapters.map((ch, idx) => (
                              <span
                                key={`${ch.subject}-${idx}`}
                                className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs text-white/95"
                              >
                                {ch.subject}: {ch.chapterLabel}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-col items-start gap-2 rounded-xl border border-white/15 bg-white/8 px-4 py-3 text-xs lg:items-end">
                        <span className="text-white/75">Exam duration</span>
                        <span className="font-mono text-xl font-semibold tabular-nums text-white">
                          {upcomingWeekly.durationMinutes} min
                        </span>
                        <span className="text-white/80">
                          CBSE 2026–27 competency pattern
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {weeklyTests.length === 0 && !upcomingWeekly && (
                <DashCard tone="soft" size="md">
                  <p className="text-sm text-ink-secondary">
                    No weekly combined tests are scheduled in your current window.
                  </p>
                </DashCard>
              )}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: GENERATED VIA TOOLS (Practice papers, Quick practice questions, Mock tests with Solved state) */}
      {(filter === 'all' || filter === 'generated') && (
        <section aria-labelledby="generated-tools-heading" className="space-y-4">
          <SectionHeader
            title={<span id="generated-tools-heading">Generated via tools</span>}
            action={
              <Link
                href={getToolHref(userId, 'quick-practice-cards')}
                className="rounded-lg border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] px-3 py-1.5 text-xs font-medium text-[var(--tone-amber-ink)] transition-colors hover:opacity-90"
              >
                New practice deck
              </Link>
            }
          />

          {loadingGenerated ? (
            <div className="rounded-2xl border border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)]/50 p-1.5">
              <div className="flex items-center justify-center rounded-xl bg-surface py-10">
                <div
                  role="status"
                  aria-label="Loading generated tools"
                  className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--tone-cobalt-border)] border-t-[var(--tone-cobalt-ink)]"
                >
                  <span className="sr-only">Loading</span>
                </div>
              </div>
            </div>
          ) : generatedArtifacts.length === 0 ? (
            <div className="rounded-2xl border border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)]/55 p-1.5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-surface p-6">
                <div className="space-y-1">
                  <p className="font-semibold text-ink-primary">
                    No tool-generated practice items yet
                  </p>
                  <p className="text-sm text-ink-secondary">
                    Practice papers, quick practice cards, and mock tests created in Tools appear here with live solved tracking.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={getToolHref(userId, 'practice-paper')}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--tone-navy-bg)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--tone-navy-surface)]"
                  >
                    <span>Create practice paper</span>
                  </Link>
                  <Link
                    href={getToolHref(userId, 'quick-practice-cards')}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] px-3.5 py-2 text-xs font-medium text-[var(--tone-amber-ink)] hover:opacity-90"
                  >
                    <span>Create quick cards</span>
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {generatedArtifacts.map((item) => {
                const isSolved = Boolean(item.solved)
                const metaSummary = summarizeArtifactCount(item)
                const openHref = getArtifactOpenHref(userId, item.toolSlug, item.id)
                const toolHref = getToolHref(userId, item.toolSlug, item.id)
                const tone = toolToneStyle(item.toolSlug)
                const createdLabel = item.createdAt
                  ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(
                      new Date(item.createdAt)
                    )
                  : ''

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-1.5 transition-colors ${
                      isSolved
                        ? 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)]/55'
                        : tone.shell
                    }`}
                  >
                    <div className="flex h-full flex-col justify-between gap-4 rounded-xl bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-md border px-2 py-0.5 font-medium ${tone.badge}`}
                            >
                              {tone.label}
                            </span>
                            {item.subject && (
                              <span
                                className={`rounded-md border px-2 py-0.5 font-medium ${subjectToneClasses(
                                  item.subject
                                )}`}
                              >
                                {item.subject}
                              </span>
                            )}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                              isSolved
                                ? 'border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]'
                                : 'border-border-subtle bg-canvas-soft text-ink-muted'
                            }`}
                          >
                            {isSolved && (
                              <span
                                aria-hidden="true"
                                className="material-symbols-outlined text-[13px]"
                              >
                                check_circle
                              </span>
                            )}
                            <span>
                              {isSolved
                                ? item.scorePercent != null
                                  ? `Solved (${item.scorePercent}%)`
                                  : 'Solved'
                                : 'Not solved'}
                            </span>
                          </span>
                        </div>

                        <h3 className="line-clamp-2 text-sm font-semibold text-ink-primary">
                          {item.chapterTitle || item.title}
                        </h3>
                        {(metaSummary || createdLabel) && (
                          <p className="text-xs text-ink-muted tabular-nums">
                            {[metaSummary, createdLabel ? `Generated ${createdLabel}` : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs">
                        <Link
                          href={toolHref}
                          className="rounded font-medium text-ink-secondary hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          Open in tool
                        </Link>
                        <Link
                          href={openHref}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium text-white transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                            isSolved
                              ? 'bg-[var(--tone-sage-ink)] hover:opacity-90'
                              : 'bg-[var(--tone-navy-bg)] hover:bg-[var(--tone-navy-surface)]'
                          }`}
                        >
                          <span>{isSolved ? 'Review solution' : 'Solve now'}</span>
                          <span
                            aria-hidden="true"
                            className="material-symbols-outlined text-sm"
                          >
                            arrow_forward
                          </span>
                        </Link>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: CHAPTER GENERATORS */}
      {(filter === 'all' || filter === 'questions') && (
        <section aria-labelledby="pyq-bank-heading" className="space-y-4">
          <SectionHeader
            title={<span id="pyq-bank-heading">Chapter questions &amp; papers</span>}
            description="Board numericals, rapid sprint cards, and chapter papers."
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Link
              href={getToolHref(userId, 'quick-practice-cards')}
              className="group rounded-2xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)]/60 p-1.5 transition-colors hover:bg-[var(--tone-amber-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <div className="flex h-full items-center justify-between gap-3 rounded-xl bg-surface p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)]">
                    <span aria-hidden="true" className="material-symbols-outlined text-xl">
                      bolt
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ink-primary">
                      Quick last minute practice cards
                    </p>
                    <p className="text-xs text-ink-secondary">Timed active recall sprint</p>
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--tone-amber-soft)] text-[var(--tone-amber-ink)] transition-transform group-hover:translate-x-0.5">
                  <span aria-hidden="true" className="material-symbols-outlined text-base">
                    arrow_forward
                  </span>
                </span>
              </div>
            </Link>

            <Link
              href={getToolHref(userId, 'practice-paper')}
              className="group rounded-2xl border border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)]/60 p-1.5 transition-colors hover:bg-[var(--tone-cobalt-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <div className="flex h-full items-center justify-between gap-3 rounded-xl bg-surface p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--tone-cobalt-border)] bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)]">
                    <span aria-hidden="true" className="material-symbols-outlined text-xl">
                      description
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ink-primary">
                      Generate chapter practice paper
                    </p>
                    <p className="text-xs text-ink-secondary">NCERT PDF blueprint paper</p>
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--tone-cobalt-soft)] text-[var(--tone-cobalt-ink)] transition-transform group-hover:translate-x-0.5">
                  <span aria-hidden="true" className="material-symbols-outlined text-base">
                    arrow_forward
                  </span>
                </span>
              </div>
            </Link>

            <Link
              href={
                activeModuleId
                  ? `/dashboard/${userId}/class/${activeModuleId}?mode=diagnostic`
                  : `/dashboard/${userId}/class?mode=diagnostic`
              }
              className="group rounded-2xl border border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)]/60 p-1.5 transition-colors hover:bg-[var(--tone-sage-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
            >
              <div className="flex h-full items-center justify-between gap-3 rounded-xl bg-surface p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--tone-sage-border)] bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)]">
                    <span aria-hidden="true" className="material-symbols-outlined text-xl">
                      edit_document
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ink-primary">
                      Co-solve live on chalkboard
                    </p>
                    <p className="text-xs text-ink-secondary">Step-by-step tutor guidance</p>
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--tone-sage-soft)] text-[var(--tone-sage-ink)] transition-transform group-hover:translate-x-0.5">
                  <span aria-hidden="true" className="material-symbols-outlined text-base">
                    arrow_forward
                  </span>
                </span>
              </div>
            </Link>
          </div>
        </section>
      )}
    </div>
  )
}

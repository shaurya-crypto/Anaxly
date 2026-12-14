'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { DashCard, SectionHeader } from '../primitives'
import type { StudyPlanData } from '../StudyPlannerCard'
import { pyqCacheStore } from '@/lib/cache/dataCache'
import {
  ScheduleState,
  fromISODate,
  getInitialScheduleSnapshot,
  hydrateAndReconcileSchedule,
  saveSchedule,
  subscribeSchedule,
  todayISO,
} from '@/lib/schedule/scheduleStore'
import {
  CRASH_COURSE_START_ISO,
  ModuleCandidate,
  ensureCrashCourseInSchedule,
  getCrashCourseDays,
} from '@/lib/schedule/crashCourseSchedule'
import { getToolHref } from '@/lib/tools/toolsCatalog'
import { evaluateCrashDayUnlock, type ProgramEntitlementSummary } from '@/lib/programAccess'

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
  curriculums: CurriculumLite[]
  activeModuleId?: string | null
  entitlement?: ProgramEntitlementSummary | null
}

type PracticeFilter = 'all' | 'crash-sets' | 'mock-tests' | 'pyq' | 'questions'

const FALLBACK_BOARD_QUESTIONS: Record<string, Array<{ id: string; year: string; marks: number; topic: string; question: string }>> = {
  maths: [
    {
      id: 'fb-m1',
      year: 'CBSE Board Pattern',
      marks: 1,
      topic: 'Coordinate Geometry',
      question: 'Find the perpendicular distance of the point P(−4, 7) from the y-axis and state the quadrant in which P lies.',
    },
    {
      id: 'fb-m2',
      year: 'CBSE Sample Paper',
      marks: 2,
      topic: 'Midpoint & Distance',
      question: 'If M(−3, 2) is the midpoint of the line segment joining A(4, −2) and B(x, y), find the coordinates of B.',
    },
    {
      id: 'fb-m3',
      year: 'CBSE Competency',
      marks: 3,
      topic: 'Algebraic Identities & Polynomials',
      question: 'Factorise completely using algebraic identities: 27x³ + y³ + z³ − 9xyz, and evaluate when x = 1, y = 2, z = −3.',
    },
    {
      id: 'fb-m4',
      year: 'CBSE Annual Exam',
      marks: 5,
      topic: 'Surface Area & Volume',
      question: 'A right circular conical tent is 8 m high and the radius of its base is 6 m. Find the area of canvas required to make the tent and the volume of air inside it (take π = 3.14).',
    },
  ],
  science: [
    {
      id: 'fb-s1',
      year: 'CBSE Board Pattern',
      marks: 1,
      topic: 'Cell Biology',
      question: 'Why are lysosomes known as the digestive bags of a eukaryotic cell?',
    },
    {
      id: 'fb-s2',
      year: 'CBSE Sample Paper',
      marks: 2,
      topic: 'Motion & Kinematics',
      question: 'A train starting from rest attains a velocity of 72 km/h in 5 minutes under uniform acceleration. Find its acceleration in m/s².',
    },
    {
      id: 'fb-s3',
      year: 'CBSE Competency',
      marks: 3,
      topic: 'Forces & Laws of Motion',
      question: 'State Newton’s Second Law of Motion and derive F = ma. Explain why a cricketer pulls his hands backwards while catching a fast-moving ball.',
    },
    {
      id: 'fb-s4',
      year: 'CBSE Annual Exam',
      marks: 5,
      topic: 'Work, Energy & Sound',
      question: 'Derive the expression for kinetic energy Eₖ = ½mv² of an object of mass m moving with uniform velocity v. Calculate the work required to stop a 1500 kg car moving at 60 km/h.',
    },
  ],
}

function shortDate(iso: string) {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(fromISODate(iso))
}

export function CrashCoursePracticeView({
  userId,
  classLevel = 'Class 9',
  stream = null,
  studyPlan,
  candidates,
  curriculums,
  activeModuleId,
  entitlement = null,
}: CrashCoursePracticeViewProps) {
  const [filter, setFilter] = useState<PracticeFilter>('all')
  const [showCompletedSets, setShowCompletedSets] = useState(false)
  const [schedule, setSchedule] = useState<ScheduleState>(() => {
    const base = getInitialScheduleSnapshot(userId, studyPlan, studyPlan?.target_exam_date || null)
    return ensureCrashCourseInSchedule(base, { classLevel, stream, candidates })
  })

  useEffect(() => {
    const reconciled = hydrateAndReconcileSchedule(userId, studyPlan, studyPlan?.target_exam_date || null)
    const enriched = ensureCrashCourseInSchedule(reconciled, { classLevel, stream, candidates })
    setSchedule(enriched)
    return subscribeSchedule(userId, (next) => {
      setSchedule(ensureCrashCourseInSchedule(next, { classLevel, stream, candidates }))
    })
  }, [userId, studyPlan, classLevel, stream, candidates])

  const toggleTaskDone = (taskId: string) => {
    const next = saveSchedule(userId, {
      ...schedule,
      tasks: schedule.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)),
    })
    setSchedule(next)
  }

  const crashDays = useMemo(() => getCrashCourseDays(classLevel, stream), [classLevel, stream])
  const dayNumByDate = useMemo(() => {
    const m = new Map<string, number>()
    crashDays.forEach((d) => m.set(d.date, d.dayNumber))
    return m
  }, [crashDays])

  const today = todayISO()
  // Before Dec 16 launch, show Week 1 (first 7 days) as upcoming/due preview; /test unlock opens all 45 days
  const horizonDate = entitlement?.testUnlockAll
    ? '2027-01-29'
    : today < CRASH_COURSE_START_ISO
      ? '2026-12-22'
      : today

  const allPracticeTasks = useMemo(
    () => schedule.tasks.filter((t) => t.kind === 'practice' && t.id.startsWith('cc-')),
    [schedule.tasks]
  )
  const duePracticeSets = useMemo(() => {
    const base = allPracticeTasks.filter((t) => t.date <= horizonDate || showCompletedSets)
    return showCompletedSets ? base : base.filter((t) => !t.done).slice(0, 12)
  }, [allPracticeTasks, horizonDate, showCompletedSets])

  const mockTasks = useMemo(
    () =>
      schedule.tasks.filter(
        (t) =>
          t.kind === 'mock' &&
          t.id.startsWith('cc-') &&
          (today >= t.date || Boolean(entitlement?.testUnlockAll))
      ),
    [schedule.tasks, today, entitlement?.testUnlockAll]
  )

  // PYQ state
  const [selectedPyqChapterId, setSelectedPyqChapterId] = useState<string | null>(
    curriculums[0]?.id || null
  )
  const [chapterPyqsData, setChapterPyqsData] = useState<any | null>(null)
  const [isLoadingPyqs, setIsLoadingPyqs] = useState(false)
  const [pyqMarkFilter, setPyqMarkFilter] = useState<'all' | '1' | '2' | '3' | '5'>('all')

  useEffect(() => {
    if (!selectedPyqChapterId) return
    const cacheKey = `client_pyq_${selectedPyqChapterId}`
    const cached = pyqCacheStore.peekStale<any>(cacheKey)
    if (cached) {
      setChapterPyqsData(cached.data)
      if (!cached.isStale) {
        setIsLoadingPyqs(false)
        return
      }
    } else {
      setIsLoadingPyqs(true)
    }

    let cancelled = false
    fetch(`/api/curriculum/pyq?curriculumId=${selectedPyqChapterId}`)
      .then((r) => r.json())
      .then((json) => {
        if (!cancelled) {
          const first = json.success && Array.isArray(json.pyqs) && json.pyqs.length > 0 ? json.pyqs[0] : null
          pyqCacheStore.set(cacheKey, first)
          setChapterPyqsData(first)
        }
      })
      .catch(() => {
        if (!cancelled && !cached) setChapterPyqsData(null)
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPyqs(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedPyqChapterId])

  const selectedCurriculum = curriculums.find((c) => c.id === selectedPyqChapterId) || null
  const pyqList = useMemo(() => {
    if (chapterPyqsData?.practice_set?.length > 0) {
      return chapterPyqsData.practice_set
    }
    const isMath = `${selectedCurriculum?.title || ''} ${selectedCurriculum?.category || ''}`
      .toLowerCase()
      .includes('math')
    return isMath ? FALLBACK_BOARD_QUESTIONS.maths : FALLBACK_BOARD_QUESTIONS.science
  }, [chapterPyqsData, selectedCurriculum])

  const filteredPyqs = useMemo(
    () =>
      pyqList.filter((q: any) =>
        pyqMarkFilter === 'all' ? true : String(q.marks) === pyqMarkFilter
      ),
    [pyqList, pyqMarkFilter]
  )

  const dueCount = allPracticeTasks.filter((t) => t.date <= horizonDate && !t.done).length
  const dueMockCount = mockTasks.filter((t) => !t.done).length

  return (
    <div className="space-y-10">
      {/* Top Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter practice items">
          {(
            [
              { id: 'all', label: 'All due', badge: dueCount + dueMockCount },
              { id: 'crash-sets', label: 'Crash course sets', badge: dueCount },
              { id: 'mock-tests', label: '3-hour mock tests', badge: mockTasks.length },
              { id: 'pyq', label: 'Past year questions', badge: pyqList.length },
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
                className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                  active
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-xs tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-canvas-soft text-ink-muted'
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
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-lg">description</span>
          <span>Generate chapter paper</span>
        </Link>
      </div>

      {/* SECTION 1: DUE CRASH COURSE PRACTICE SETS */}
      {(filter === 'all' || filter === 'crash-sets') && (
        <section aria-labelledby="due-sets-heading" className="space-y-4">
          <SectionHeader
            title={<span id="due-sets-heading">Due crash course practice sets</span>}
            description="Synced with your 45-day schedule."
            action={
              <button
                type="button"
                onClick={() => setShowCompletedSets((v) => !v)}
                className="cursor-pointer rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              >
                {showCompletedSets ? 'Show due only' : 'Include completed sets'}
              </button>
            }
          />

          {duePracticeSets.length === 0 ? (
            <DashCard tone="soft" size="md" className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="font-semibold text-ink-primary">All current crash course sets are done</p>
                <p className="text-sm text-ink-secondary">
                  Every assigned daily question set in this window has been completed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCompletedSets(true)}
                className="cursor-pointer rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-sm font-medium text-ink-primary hover:bg-canvas"
              >
                Review completed
              </button>
            </DashCard>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {duePracticeSets.map((task) => {
                const dayNum = dayNumByDate.get(task.date)
                const cleanTopic = task.title.replace(/^Daily Questions:\s*/i, '')
                const isLocked = !evaluateCrashDayUnlock({
                  dayNumber: dayNum ?? 1,
                  date: task.date,
                  hasCrashCourse: Boolean(entitlement?.hasCrashCourse || entitlement?.testUnlockAll),
                  purchasedClassLevel: entitlement?.lockedClassLevel,
                  targetClassLevel: classLevel,
                  todayIso: today,
                  unlockAllCrashDays: Boolean(entitlement?.testUnlockAll),
                }).unlocked
                return (
                  <DashCard
                    key={task.id}
                    size="sm"
                    className={`flex flex-col justify-between gap-4 transition-[border-color,background-color,box-shadow] duration-150 ${
                      task.done ? 'border-accent-sage/40 bg-accent-sage-soft/35' : 'hover:border-border-strong hover:shadow-soft'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => {
                          if (!isLocked) toggleTaskDone(task.id)
                        }}
                        aria-pressed={task.done}
                        aria-label={
                          isLocked
                            ? `"${cleanTopic}" is locked`
                            : task.done
                              ? `Mark "${cleanTopic}" not done`
                              : `Mark "${cleanTopic}" done`
                        }
                        className={`mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm disabled:cursor-not-allowed disabled:opacity-40 ${
                          task.done
                            ? 'border-accent-sage bg-accent-sage text-white'
                            : 'border-border-strong bg-surface hover:border-accent-sage'
                        }`}
                      >
                        {task.done && <span aria-hidden="true" className="material-symbols-outlined text-base">check</span>}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {dayNum && (
                            <span className="rounded bg-canvas-soft px-2 py-0.5 font-medium tabular-nums text-ink-secondary">
                              Day {dayNum} · {shortDate(task.date)}
                            </span>
                          )}
                          {task.subject && (
                            <span className="rounded bg-secondary/10 px-2 py-0.5 font-medium text-secondary">
                              {task.subject}
                            </span>
                          )}
                          <span className="text-ink-muted tabular-nums">{task.durationMin} min</span>
                        </div>
                        <h3 className={`text-sm font-semibold text-ink-primary ${task.done ? 'line-through opacity-75' : ''}`}>
                          {cleanTopic}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs">
                      <span className={task.done ? 'font-medium text-accent-sage' : 'text-ink-muted'}>
                        {task.done ? 'Completed' : 'Due practice set · 10 questions'}
                      </span>
                      <div className="flex items-center gap-3">
                        <Link
                          href={getToolHref(userId, 'practice-paper', null, {
                            topic: cleanTopic,
                            subject: task.subject,
                          })}
                          className="font-semibold text-primary hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          Practice set
                        </Link>
                        {task.moduleId && (
                          <Link
                            href={`/dashboard/${userId}/class/${task.moduleId}?mode=diagnostic`}
                            className="font-medium text-ink-secondary hover:text-ink-primary rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                          >
                            With tutor
                          </Link>
                        )}
                      </div>
                    </div>
                  </DashCard>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: FINAL 3-HOUR MOCK EXAM (only shown on/after its scheduled date) */}
      {(filter === 'all' || filter === 'mock-tests') && mockTasks.length > 0 && (
        <section aria-labelledby="mocks-heading" className="space-y-4">
          <SectionHeader
            title={<span id="mocks-heading">3-hour crash course mock exam</span>}
            description="Final Sunday 80-mark board-pattern paper with DB progress & timer resume."
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {mockTasks.map((m) => {
              const dayNum = dayNumByDate.get(m.date) || 41
              return (
                <DashCard
                  key={m.id}
                  size="sm"
                  className={`flex flex-col justify-between gap-4 transition-[border-color,box-shadow] duration-150 ${
                    m.done ? 'border-accent-sage/40 bg-accent-sage-soft/35' : 'hover:border-border-strong hover:shadow-soft'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="rounded-md bg-primary/10 px-2 py-0.5 font-semibold tabular-nums text-primary">
                        Sunday · {shortDate(m.date)}
                      </span>
                      <span className="font-mono text-ink-muted tabular-nums">180 min · 80 marks</span>
                    </div>
                    <h3 className="text-base font-semibold text-ink-primary">
                      Final Mock Exam
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      {m.title.replace(/^3-Hour (?:Final Mock Exam|Weekly Mock Test \d+):\s*/i, '')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-border-subtle pt-3">
                    {(() => {
                      const mockLocked = !evaluateCrashDayUnlock({
                        dayNumber: dayNum,
                        date: m.date,
                        hasCrashCourse: Boolean(entitlement?.hasCrashCourse || entitlement?.testUnlockAll),
                        purchasedClassLevel: entitlement?.lockedClassLevel,
                        targetClassLevel: classLevel,
                        todayIso: today,
                        unlockAllCrashDays: Boolean(entitlement?.testUnlockAll),
                      }).unlocked
                      return (
                        <button
                          type="button"
                          disabled={mockLocked}
                          onClick={() => {
                            if (!mockLocked) toggleTaskDone(m.id)
                          }}
                          className="cursor-pointer text-xs font-medium text-ink-secondary hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {m.done ? 'Completed ✓' : mockLocked ? 'Coming soon' : 'Mark completed'}
                        </button>
                      )
                    })()}
                    <Link
                      href={`/dashboard/${userId}/exam/${encodeURIComponent(m.id)}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2"
                    >
                      <span>{m.done ? 'Review / Retake' : 'Start 3-hr exam'}</span>
                      <span aria-hidden="true" className="material-symbols-outlined text-sm">arrow_forward</span>
                    </Link>
                  </div>
                </DashCard>
              )
            })}
          </div>
        </section>
      )}

      {/* SECTION 3: CHAPTER GENERATORS + BOARD PYQ HUB */}
      {(filter === 'all' || filter === 'pyq' || filter === 'questions') && (
        <section aria-labelledby="pyq-bank-heading" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Custom Chapter Question & Paper Generators */}
          <DashCard size="md" className="flex flex-col justify-between gap-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 id="pyq-bank-heading" className="font-editorial text-2xl text-ink-primary">
                  Chapter questions &amp; papers
                </h3>
                <p className="text-sm leading-relaxed text-ink-secondary">
                  Board numericals, rapid sprint cards, and chapter papers.
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <Link
                  href={getToolHref(userId, 'quick-practice-cards')}
                  className="flex items-center justify-between rounded-xl border border-border-subtle bg-canvas-soft/60 p-3.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft"
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-lg text-primary">bolt</span>
                    <span>Quick last minute question practice cards</span>
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-base text-ink-muted">arrow_forward</span>
                </Link>

                <Link
                  href={getToolHref(userId, 'practice-paper')}
                  className="flex items-center justify-between rounded-xl border border-border-subtle bg-canvas-soft/60 p-3.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft"
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-lg text-secondary">description</span>
                    <span>Generate practice paper for selected chapter</span>
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-base text-ink-muted">arrow_forward</span>
                </Link>

                <Link
                  href={getToolHref(userId, 'quick-practice-cards')}
                  className="flex items-center justify-between rounded-xl border border-border-subtle bg-canvas-soft/60 p-3.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft"
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-lg text-accent-sage">bolt</span>
                    <span>Quick last minute question practice cards</span>
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-base text-ink-muted">arrow_forward</span>
                </Link>
              </div>
            </div>

            <div className="border-t border-border-subtle pt-4">
              <Link
                href={
                  activeModuleId
                    ? `/dashboard/${userId}/class/${activeModuleId}?mode=diagnostic`
                    : `/dashboard/${userId}/class?mode=diagnostic`
                }
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">edit_document</span>
                <span>Co-solve live diagnostic on chalkboard</span>
              </Link>
            </div>
          </DashCard>

          {/* Right: Board Past Year Questions (PYQs) */}
          <DashCard size="md" className="flex flex-col justify-between gap-5 lg:col-span-7">
            <div className="space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h3 className="font-editorial text-2xl text-ink-primary">Board past year questions</h3>
                  <p className="text-xs text-ink-secondary mt-0.5">
                    With mark allocation and live chalkboard solving.
                  </p>
                </div>

                {curriculums.length > 0 && (
                  <div className="flex items-center gap-2">
                    <label htmlFor="pyq-chapter-select" className="sr-only">
                      Select chapter for past year questions
                    </label>
                    <select
                      id="pyq-chapter-select"
                      value={selectedPyqChapterId || ''}
                      onChange={(e) => setSelectedPyqChapterId(e.target.value)}
                      className="h-9 max-w-[220px] cursor-pointer truncate rounded-lg border border-border-subtle bg-canvas px-3 text-xs text-ink-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                    >
                      {curriculums.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['all', '1', '2', '3', '5'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPyqMarkFilter(m)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                      pyqMarkFilter === m
                        ? 'bg-secondary text-white'
                        : 'border border-border-subtle bg-canvas text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {m === 'all' ? 'All marks' : `${m} mark${m !== '1' ? 's' : ''}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[360px] min-h-[220px] space-y-3 overflow-y-auto pr-1">
              {isLoadingPyqs ? (
                <div className="py-12 text-center text-xs text-ink-muted">Loading past year questions…</div>
              ) : filteredPyqs.length === 0 ? (
                <div className="py-10 text-center text-xs text-ink-muted">
                  No {pyqMarkFilter}-mark questions in this chapter filter.
                </div>
              ) : (
                filteredPyqs.map((q: any, idx: number) => (
                  <div
                    key={q.id || idx}
                    className="space-y-2 rounded-xl border border-border-subtle bg-canvas p-4 transition-colors hover:border-ink-muted"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="rounded bg-surface px-2 py-0.5 font-medium text-secondary border border-border-subtle">
                        {q.year || 'Board Exam'}
                      </span>
                      <span className="rounded bg-surface px-2 py-0.5 font-medium tabular-nums text-ink-primary border border-border-subtle">
                        {q.marks || 1} mark{(q.marks || 1) > 1 ? 's' : ''}
                      </span>
                    </div>
                    <p className="text-sm font-medium leading-relaxed text-ink-primary">{q.question}</p>
                    <div className="flex items-center justify-between border-t border-border-subtle/70 pt-2 text-xs">
                      <span className="text-ink-muted">{q.topic || 'Core concept'}</span>
                      <Link
                        href={
                          activeModuleId
                            ? `/dashboard/${userId}/class/${activeModuleId}?pyqQuestion=${encodeURIComponent(q.question)}`
                            : `/dashboard/${userId}/class?pyqQuestion=${encodeURIComponent(q.question)}`
                        }
                        className="inline-flex items-center gap-1 rounded font-medium text-secondary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                      >
                        <span>Solve on chalkboard</span>
                        <span aria-hidden="true" className="material-symbols-outlined text-sm">arrow_forward</span>
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          </DashCard>
        </section>
      )}
    </div>
  )
}

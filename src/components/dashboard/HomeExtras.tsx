'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { DashCard, SectionHeader } from './primitives'
import type { StudyPlanData } from './StudyPlannerCard'
import {
  KIND_META,
  ScheduleState,
  endTime,
  getInitialScheduleSnapshot,
  hydrateAndReconcileSchedule,
  saveSchedule,
  sortTasks,
  subscribeSchedule,
} from '@/lib/schedule/scheduleStore'
import {
  ModuleCandidate,
  defaultCrashCourseSelectedDate,
  ensureCrashCourseInSchedule,
  getCrashCourseDayByDate,
} from '@/lib/schedule/crashCourseSchedule'
import { ToolsHubView } from './tools/ToolsHubView'
import { evaluateCrashDayUnlock, hasUnlimitedCurriculumAccess, isCurriculumExplicitlyUnlocked, isMainCourseLaunched, ProgramEntitlementSummary, todayIST } from '@/lib/programAccess'
import { getSubjectTone, SCHOLASTIC_TONES } from '@/lib/scholasticTones'

export interface HomeExtrasProps {
  userId: string
  studyPlan?: StudyPlanData | null
  activeModuleId?: string | null
  activeModuleTitle?: string | null
  classLevel?: string | null
  stream?: string | null
  enrolledSubjects?: string[] | null
  entitlement?: ProgramEntitlementSummary | null
  candidates?: ModuleCandidate[]
  onOpenQuiz?: () => void
  onOpenSchedule?: () => void
  onOpenPractice?: () => void
  onOpenSyllabus?: () => void
  onOpenTools?: () => void
}

export function HomeExtras({
  userId,
  studyPlan,
  activeModuleId,
  activeModuleTitle,
  classLevel = 'Class 9',
  stream = null,
  enrolledSubjects = null,
  entitlement,
  candidates = [],
  onOpenQuiz,
  onOpenSchedule,
  onOpenPractice,
  onOpenTools,
}: HomeExtrasProps) {
  const [schedule, setSchedule] = useState<ScheduleState>(() => {
    const base = getInitialScheduleSnapshot(userId, studyPlan, studyPlan?.target_exam_date || null)
    return ensureCrashCourseInSchedule(base, { classLevel, stream, enrolledSubjects, candidates })
  })

  useEffect(() => {
    const reconciled = hydrateAndReconcileSchedule(userId, studyPlan, studyPlan?.target_exam_date || null)
    const enriched = ensureCrashCourseInSchedule(reconciled, { classLevel, stream, enrolledSubjects, candidates })
    setSchedule(enriched)
    return subscribeSchedule(userId, (next) =>
      setSchedule(ensureCrashCourseInSchedule(next, { classLevel, stream, enrolledSubjects, candidates }))
    )
  }, [userId, studyPlan, classLevel, stream, enrolledSubjects, candidates])

  const today = todayIST()
  const focusDate = defaultCrashCourseSelectedDate(today)
  const ccDay = getCrashCourseDayByDate(focusDate, classLevel, stream, enrolledSubjects)
  const focusTasks = sortTasks(schedule.tasks.filter((t) => t.date === focusDate && t.id.startsWith('cc-')))
  const focusDone = focusTasks.filter((t) => t.done).length
  const dayNum = ccDay?.dayNumber ?? 1
  const heroDayUnlock = evaluateCrashDayUnlock({
    dayNumber: dayNum,
    date: focusDate,
    hasCrashCourse: Boolean(entitlement?.hasCrashCourse),
    purchasedClassLevel: entitlement?.lockedClassLevel,
    targetClassLevel: classLevel,
    todayIso: today,
    unlockAllCrashDays: Boolean(entitlement?.unlockAllCrashDays),
  })

  const toggleTaskDone = (taskId: string) => {
    const next = saveSchedule(userId, {
      ...schedule,
      tasks: schedule.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)),
    })
    setSchedule(next)
  }

  const handlePracticeNav = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onOpenPractice && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault()
      onOpenPractice()
    }
  }

  const handleScheduleNav = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onOpenSchedule && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault()
      onOpenSchedule()
    }
  }

  const moduleCurrMap = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const c of candidates) {
      if (c.moduleId && c.curriculumId) map.set(c.moduleId, c.curriculumId)
    }
    return map
  }, [candidates])

  const hasUnlimitedAccess = hasUnlimitedCurriculumAccess(entitlement)
  const mainLaunched = isMainCourseLaunched() || hasUnlimitedAccess

  return (
    <>
      <section aria-labelledby="todays-plan-heading" className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <DashCard size="md" className="space-y-4 lg:col-span-8">
          <SectionHeader
            as="h3"
            title={<span id="todays-plan-heading">Today&apos;s plan</span>}
            description={
              focusTasks.length
                ? `Day ${dayNum} · ${focusDone} of ${focusTasks.length} completed`
                : ccDay?.holidayTitle || 'Scheduled rest day'
            }
            action={
              <Link
                href={`/dashboard/${userId}/schedule`}
                onClick={handleScheduleNav}
                className="inline-flex items-center gap-1 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              >
                <span>Full schedule</span>
                <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_forward</span>
              </Link>
            }
          />

          {focusTasks.length > 0 ? (
            <ul className="divide-y divide-border-subtle">
              {focusTasks.map((t) => {
                const unlock = evaluateCrashDayUnlock({
                  dayNumber: dayNum,
                  date: t.date,
                  hasCrashCourse: Boolean(entitlement?.hasCrashCourse),
                  purchasedClassLevel: entitlement?.lockedClassLevel,
                  targetClassLevel: classLevel,
                  todayIso: today,
                  unlockAllCrashDays: Boolean(entitlement?.unlockAllCrashDays),
                })
                const explicitChapterOk = Boolean(
                  t.moduleId && isCurriculumExplicitlyUnlocked(entitlement, moduleCurrMap.get(t.moduleId))
                )
                const isLocked = !explicitChapterOk && !unlock.unlocked
                return (
                  <li key={t.id} className="flex items-center gap-3 py-3">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => {
                        if (!isLocked) toggleTaskDone(t.id)
                      }}
                      aria-pressed={t.done}
                      aria-label={
                        isLocked
                          ? `"${t.title}" is locked until ${t.date}`
                          : t.done
                            ? `Mark "${t.title}" not done`
                            : `Mark "${t.title}" done`
                      }
                      className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm disabled:cursor-not-allowed disabled:opacity-40 ${
                        t.done
                          ? 'border-accent-sage bg-accent-sage text-white'
                          : 'border-border-strong bg-surface hover:border-accent-sage'
                      }`}
                    >
                      {t.done && <span aria-hidden="true" className="material-symbols-outlined text-sm">check</span>}
                    </button>
                    <span className="hidden w-24 shrink-0 font-mono text-xs tabular-nums text-ink-muted sm:inline-block">
                      {t.start}–{endTime(t.start, t.durationMin)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <p
                          className={`truncate text-sm font-medium ${
                            t.done ? 'text-ink-muted line-through' : 'text-ink-primary'
                          }`}
                        >
                          {t.title}
                        </p>
                        {t.subject && (
                          <span
                            className={`hidden shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold sm:inline-flex ${getSubjectTone(t.subject).chip}`}
                          >
                            {t.subject}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted sm:hidden tabular-nums">
                        {t.start}–{endTime(t.start, t.durationMin)} · {t.subject || KIND_META[t.kind].label}
                      </p>
                    </div>
                    {t.kind === 'lesson' ? (
                      isLocked ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-canvas-soft/80 px-2.5 py-1 text-[11px] font-medium text-ink-muted backdrop-blur-xs">
                          <span aria-hidden="true" className="material-symbols-outlined text-xs">lock</span>
                          <span>{unlock.reason === 'crash_before_date' ? 'Coming soon' : 'Crash Course'}</span>
                        </span>
                      ) : !t.id.startsWith('cc-') && t.moduleId && !mainLaunched && !explicitChapterOk ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-canvas-soft/80 px-2.5 py-1 text-[11px] font-medium text-ink-muted backdrop-blur-xs">
                          Coming soon
                        </span>
                      ) : (
                        <Link
                          href={
                            t.moduleId
                              ? `/dashboard/${userId}/class/${t.moduleId}?crashcourse&day=${dayNum}`
                              : `/dashboard/${userId}/class?crashcourse&day=${dayNum}`
                          }
                          className="shrink-0 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          {t.done ? 'Review' : 'Start class'}
                        </Link>
                      )
                    ) : t.kind === 'mock' ? (
                      isLocked ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-canvas-soft/80 px-2.5 py-1 text-[11px] font-medium text-ink-muted backdrop-blur-xs">
                          Coming soon
                        </span>
                      ) : (
                        <Link
                          href={`/dashboard/${userId}/exam/${encodeURIComponent(t.id)}`}
                          prefetch={false}
                          className="shrink-0 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                        >
                          Open mock
                        </Link>
                      )
                    ) : (
                      <Link
                        href={`/dashboard/${userId}/practice?date=${focusDate}`}
                        className="shrink-0 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink-primary transition-colors hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                      >
                        Practice
                      </Link>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink-secondary">
              {ccDay?.holidayTitle || 'Open the schedule to view upcoming sessions.'}
            </p>
          )}
        </DashCard>

        <DashCard tone="soft" size="md" className="flex flex-col justify-between gap-4 lg:col-span-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <h3 className="font-editorial text-xl text-ink-primary">Quick actions</h3>
              <p className="text-xs text-ink-muted tabular-nums">
                Day {dayNum} · {focusDate}
              </p>
            </div>
            <div className="space-y-2">
              {activeModuleId && onOpenQuiz && (
                heroDayUnlock.unlocked ? (
                  <button
                    type="button"
                    onClick={onOpenQuiz}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 text-left text-sm font-medium text-ink-primary transition-colors hover:border-[var(--tone-cobalt-border)] hover:bg-[var(--tone-cobalt-soft)]/45 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                  >
                    <span className="truncate pr-2">
                      Chapter quiz{activeModuleTitle ? `: ${activeModuleTitle.split(':')[0]}` : ''}
                    </span>
                    <span aria-hidden="true" className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${SCHOLASTIC_TONES.cobalt.iconBox}`}>
                      <span className="material-symbols-outlined text-base">quiz</span>
                    </span>
                  </button>
                ) : (
                  <div
                    aria-disabled="true"
                    title={heroDayUnlock.message}
                    className="flex w-full cursor-not-allowed items-center justify-between rounded-xl border border-border-subtle bg-surface/60 px-3.5 py-2.5 text-left text-sm text-ink-muted"
                  >
                    <span className="truncate pr-2">
                      Chapter quiz{activeModuleTitle ? `: ${activeModuleTitle.split(':')[0]}` : ''}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium">
                      <span aria-hidden="true" className="material-symbols-outlined text-sm">lock</span>
                      {focusDate}
                    </span>
                  </div>
                )
              )}
              {heroDayUnlock.unlocked ? (
                <Link
                  href={
                    activeModuleId
                      ? `/dashboard/${userId}/class/${activeModuleId}?mode=review`
                      : `/dashboard/${userId}/class?mode=review`
                  }
                  className="flex w-full items-center justify-between rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 text-sm font-medium text-ink-primary transition-colors hover:border-[var(--tone-sage-border)] hover:bg-[var(--tone-sage-soft)]/45 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                >
                  <span>5-min flash review</span>
                  <span aria-hidden="true" className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${SCHOLASTIC_TONES.sage.iconBox}`}>
                    <span className="material-symbols-outlined text-base">history_edu</span>
                  </span>
                </Link>
              ) : (
                <div
                  aria-disabled="true"
                  title={heroDayUnlock.message}
                  className="flex w-full cursor-not-allowed items-center justify-between rounded-xl border border-border-subtle bg-surface/60 px-3.5 py-2.5 text-sm text-ink-muted"
                >
                  <span>5-min flash review</span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium">
                    <span aria-hidden="true" className="material-symbols-outlined text-sm">lock</span>
                    {focusDate}
                  </span>
                </div>
              )}
              <Link
                href={`/dashboard/${userId}/practice`}
                onClick={handlePracticeNav}
                className="flex w-full items-center justify-between rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 text-sm font-medium text-ink-primary transition-colors hover:border-[var(--tone-amber-border)] hover:bg-[var(--tone-amber-soft)]/45 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              >
                <span>Weekly tests &amp; tools</span>
                <span aria-hidden="true" className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${SCHOLASTIC_TONES.amber.iconBox}`}>
                  <span className="material-symbols-outlined text-base">arrow_forward</span>
                </span>
              </Link>
            </div>
          </div>

          <div className="border-t border-border-subtle pt-3">
            <Link
              href={`/dashboard/${userId}/schedule`}
              onClick={handleScheduleNav}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-sm">calendar_month</span>
              <span>45-day calendar</span>
            </Link>
          </div>
        </DashCard>
      </section>

      <ToolsHubView
        userId={userId}
        classLevel={classLevel}
        compact
        maxCards={3}
        onOpenTools={onOpenTools}
        unlockComingSoon={hasUnlimitedAccess}
      />
    </>
  )
}

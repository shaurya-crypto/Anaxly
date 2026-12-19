'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DashCard, SectionHeader } from '../primitives'
import type { StudyPlanData } from '../StudyPlannerCard'
import {
  ExamEntry,
  KIND_META,
  MissedStrategy,
  ScheduleState,
  ScheduleSyncStatus,
  ScheduleTask,
  TaskKind,
  addDays,
  daysBetween,
  endTime,
  fixMissedTasks,
  fromISODate,
  generateLocalPlan,
  getInitialScheduleSnapshot,
  getMissedTasks,
  getScheduleSyncStatus,
  hydrateAndReconcileSchedule,
  normalizeScheduleState,
  saveSchedule,
  sortTasks,
  subscribeSchedule,
  subscribeScheduleSyncStatus,
  syncCompletedModulesIntoSchedule,
  toISODate,
  uid,
} from '@/lib/schedule/scheduleStore'
import {
  CRASH_COURSE_START_ISO,
  defaultCrashCourseSelectedDate,
  ensureCrashCourseInSchedule,
  getCrashCourseDays,
} from '@/lib/schedule/crashCourseSchedule'
import {
  evaluateCrashDayUnlock,
  hasUnlimitedCurriculumAccess,
  isCurriculumExplicitlyUnlocked,
  isMainCourseLaunched,
  ProgramEntitlementSummary,
  todayIST,
} from '@/lib/programAccess'
import { getSubjectTone, SCHOLASTIC_TONES } from '@/lib/scholasticTones'

export interface ScheduleChapter {
  moduleId: string
  curriculumId?: string
  title: string
  subject?: string
  category?: string
  chapterTitle?: string
  orderIndex?: number
  completed?: boolean
  courseMode?: 'full_syllabus' | 'crash_course'
}

export interface ScheduleViewProps {
  userId: string
  chapters: ScheduleChapter[]
  studyPlan?: StudyPlanData | null
  planExamDate?: string | null
  classLevel?: string | null
  stream?: string | null
  enrolledSubjects?: string[] | null
  entitlement?: ProgramEntitlementSummary | null
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const inputClass =
  'h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-ink-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'
const btnPrimary =
  'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2 disabled:opacity-50'
const btnGhost =
  'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-2 disabled:opacity-50'

function formatDayHeading(iso: string) {
  const d = fromISODate(iso)
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d)
}

function to12h(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  const suffix = (h || 0) >= 12 ? 'PM' : 'AM'
  return `${(((h || 0) + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${suffix}`
}

export function ScheduleView({
  userId,
  chapters,
  studyPlan,
  planExamDate,
  classLevel = 'Class 9',
  stream = null,
  enrolledSubjects = null,
  entitlement = null,
}: ScheduleViewProps) {
  const today = todayIST()
  const initialSelected = defaultCrashCourseSelectedDate(today)
  const hasUnlimitedAccess = hasUnlimitedCurriculumAccess(entitlement)
  const mainLaunched = isMainCourseLaunched() || hasUnlimitedAccess

  const [state, setState] = useState<ScheduleState>(() => {
    const base = getInitialScheduleSnapshot(userId, studyPlan, planExamDate)
    return ensureCrashCourseInSchedule(base, { classLevel, stream, enrolledSubjects, candidates: chapters })
  })

  const [syncStatus, setSyncStatus] = useState<ScheduleSyncStatus>(() => getScheduleSyncStatus(userId))
  const [selected, setSelected] = useState<string>(initialSelected)
  const [month, setMonth] = useState<Date>(() => {
    const d = fromISODate(initialSelected)
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const TIMETABLE_COMING_SOON = !hasUnlimitedAccess
  const [editing, setEditing] = useState<ScheduleTask | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [examOpen, setExamOpen] = useState(false)
  const detailRef = useRef<HTMLElement | null>(null)
  const [calendarMode, setCalendarMode] = useState<'month' | 'list'>('month')

  const crashDays = useMemo(
    () => getCrashCourseDays(classLevel, stream, enrolledSubjects),
    [classLevel, stream, enrolledSubjects]
  )
  const crashDayByDate = useMemo(() => {
    const m = new Map<string, (typeof crashDays)[number]>()
    for (const d of crashDays) m.set(d.date, d)
    return m
  }, [crashDays])

  const completedModuleIdsKey = useMemo(
    () =>
      chapters
        .filter((c) => c.completed)
        .map((c) => c.moduleId)
        .sort()
        .join(','),
    [chapters]
  )

  useEffect(() => {
    const reconciled = hydrateAndReconcileSchedule(userId, studyPlan, planExamDate)
    const withCrashCourse = ensureCrashCourseInSchedule(reconciled, {
      classLevel,
      stream,
      enrolledSubjects,
      candidates: chapters,
    })
    const completedSet = new Set(completedModuleIdsKey ? completedModuleIdsKey.split(',') : [])
    const autoSynced = syncCompletedModulesIntoSchedule(withCrashCourse, completedSet, today)
    const finalState = autoSynced || withCrashCourse

    const taskSig = (list: ScheduleTask[]) =>
      list.map((t) => `${t.id}|${t.date}|${t.moduleId || ''}|${t.done ? 1 : 0}|${t.title}`).join(';')

    if (taskSig(finalState.tasks) !== taskSig(reconciled.tasks) || Boolean(autoSynced)) {
      const saved = saveSchedule(userId, finalState)
      setState(saved)
    } else {
      setState(finalState)
    }

    const unsub = subscribeSchedule(userId, (next) => {
      setState(ensureCrashCourseInSchedule(next, { classLevel, stream, enrolledSubjects, candidates: chapters }))
    })
    const unsubSync = subscribeScheduleSyncStatus(userId, (status) => setSyncStatus(status))
    return () => {
      unsub()
      unsubSync()
    }
  }, [userId, studyPlan, planExamDate, classLevel, stream, enrolledSubjects, chapters, completedModuleIdsKey, today])

  const commit = (next: ScheduleState) => {
    const saved = saveSchedule(userId, next)
    setState(saved)
  }

  const tasksByDate = useMemo(() => {
    const map: Record<string, ScheduleTask[]> = {}
    for (const t of sortTasks(state.tasks)) {
      if (t.kind === 'break') continue
      ;(map[t.date] ||= []).push(t)
    }
    return map
  }, [state.tasks])

  const grid = useMemo(() => {
    const first = new Date(month)
    const lead = (first.getDay() + 6) % 7
    const start = new Date(first)
    start.setDate(first.getDate() - lead)
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return { iso: toISODate(d), inMonth: d.getMonth() === month.getMonth(), day: d.getDate() }
    })
  }, [month])

  const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(month)
  const missedCustomTasks = useMemo(() => getMissedTasks(state, today), [state, today])

  const toggleDone = (id: string) => {
    commit({
      ...state,
      tasks: state.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    })
  }

  const removeTask = (id: string) => {
    commit({
      ...state,
      tasks: state.tasks.filter((t) => t.id !== id),
    })
  }

  const upsertTask = (task: ScheduleTask) => {
    const exists = state.tasks.some((t) => t.id === task.id)
    commit({
      ...state,
      tasks: sortTasks(exists ? state.tasks.map((t) => (t.id === task.id ? task : t)) : [...state.tasks, task]),
    })
    setEditing(null)
  }

  const fixMissed = (strategy: MissedStrategy) => {
    commit(fixMissedTasks(state, strategy, today))
  }

  const setAllDayDone = (iso: string, done: boolean) => {
    commit({
      ...state,
      tasks: state.tasks.map((t) => (t.date === iso && t.kind !== 'break' ? { ...t, done } : t)),
    })
  }

  const handleSelectDate = (iso: string) => {
    setSelected(iso)
    // Phones show only dots in the grid: bring the day's full plan into view.
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
    const clickedDate = fromISODate(iso)
    if (
      clickedDate.getMonth() !== month.getMonth() ||
      clickedDate.getFullYear() !== month.getFullYear()
    ) {
      setMonth(new Date(clickedDate.getFullYear(), clickedDate.getMonth(), 1))
    }
  }

  const newCustomTask = (): ScheduleTask => {
    const sameDayCustom = (tasksByDate[selected] || []).filter((t) => !t.id.startsWith('cc-'))
    const last = sameDayCustom[sameDayCustom.length - 1]
    return {
      id: `custom-${uid()}`,
      date: selected,
      start: last ? endTime(last.start, last.durationMin + 10) : state.startTime || '07:30',
      durationMin: 30,
      title: '',
      kind: 'revision',
      done: false,
    }
  }

  const selectedCrashDay = crashDayByDate.get(selected) || null
  const dayTasks = tasksByDate[selected] || []
  const crashClassTasks = dayTasks.filter((t) => t.id.startsWith('cc-') && t.kind === 'lesson')
  const crashQuestionAndMockTasks = dayTasks.filter((t) => t.id.startsWith('cc-') && t.kind !== 'lesson')
  const customTimetableTasks = dayTasks.filter((t) => !t.id.startsWith('cc-'))
  const dayDoneCount = dayTasks.filter((t) => t.done).length
  const isDayCompletelyDone = dayTasks.length > 0 && dayDoneCount === dayTasks.length

  const moduleCurrMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const ch of chapters) {
      if (ch.moduleId && ch.curriculumId) map.set(ch.moduleId, ch.curriculumId)
    }
    return map
  }, [chapters])

  const isTaskExplicitlyUnlocked = (t: ScheduleTask) =>
    Boolean(t.moduleId && isCurriculumExplicitlyUnlocked(entitlement, moduleCurrMap.get(t.moduleId)))

  const hasCrashCourseAccess = Boolean(entitlement?.hasCrashCourse)
  const unlockAllCrashDays = hasUnlimitedAccess
  // Crash course items on a day that has not unlocked yet cannot be ticked off: the class
  // has not happened. Same rule the "Start class" button uses.
  const selectedDayLocked =
    Boolean(selectedCrashDay) &&
    !evaluateCrashDayUnlock({
      dayNumber: selectedCrashDay?.dayNumber ?? 1,
      date: selected,
      hasCrashCourse: hasCrashCourseAccess,
      purchasedClassLevel: entitlement?.lockedClassLevel,
      targetClassLevel: classLevel,
      todayIso: today,
      unlockAllCrashDays,
    }).unlocked

  return (
    <div className="space-y-8">
      {/* Missed custom/main timetable tasks banner (never shifts fixed Crash Course days) */}
      {missedCustomTasks.length > 0 && (
        <DashCard tone="soft" size="md" className="flex flex-col gap-4 border-accent-warm/40 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span aria-hidden="true" className="material-symbols-outlined mt-0.5 text-2xl text-accent-warm">event_busy</span>
            <div>
              <p className="font-semibold text-ink-primary">
                {missedCustomTasks.length} custom timetable task{missedCustomTasks.length === 1 ? '' : 's'} pending from earlier days
              </p>
              <p className="text-sm text-ink-secondary">
                Reschedule your personal timetable tasks forward. Scheduled crash course dates stay fixed.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={() => fixMissed('spread')}>
              Spread over next days
            </button>
            <button type="button" className={btnGhost} onClick={() => fixMissed('shift')}>
              Shift plan forward
            </button>
            <button type="button" className={btnGhost} onClick={() => fixMissed('drop')}>
              Skip them
            </button>
          </div>
        </DashCard>
      )}

      {/* ================================================= Unified Calendar + Timetable Controls */}
      <section aria-labelledby="cal-controls" className="space-y-4">
        <div id="cal-controls" className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          {/* Month navigation: prev · label · next · Today, kept together */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={btnGhost + ' w-11 justify-center px-0'}
                aria-label="Previous month"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">chevron_left</span>
              </button>
              <h2 className="min-w-32 text-center text-base font-semibold text-ink-primary tabular-nums" suppressHydrationWarning>
                {monthLabel}
              </h2>
              <button
                type="button"
                className={btnGhost + ' w-11 justify-center px-0'}
                aria-label="Next month"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">chevron_right</span>
              </button>
            </div>
            <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-0.5" role="group" aria-label="Calendar view">
              {(['month', 'list'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={calendarMode === m}
                  onClick={() => setCalendarMode(m)}
                  className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                    calendarMode === m ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-base">{m === 'month' ? 'calendar_month' : 'event_note'}</span>
                  {m === 'month' ? 'Month' : 'List'}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-0.5" role="group" aria-label="Crash course months">
              <button
                type="button"
                onClick={() => {
                  setMonth(new Date(2026, 11, 1))
                  if (!selected.startsWith('2026-12')) setSelected(CRASH_COURSE_START_ISO)
                }}
                aria-pressed={month.getFullYear() === 2026 && month.getMonth() === 11}
                className={`min-h-9 cursor-pointer rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                  month.getFullYear() === 2026 && month.getMonth() === 11 ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Dec 2026
              </button>
              <button
                type="button"
                onClick={() => {
                  setMonth(new Date(2027, 0, 1))
                  if (!selected.startsWith('2027-01')) setSelected('2027-01-01')
                }}
                aria-pressed={month.getFullYear() === 2027 && month.getMonth() === 0}
                className={`min-h-9 cursor-pointer rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                  month.getFullYear() === 2027 && month.getMonth() === 0 ? 'bg-primary text-white' : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Jan 2027
              </button>
            </div>
          </div>

          {/* Planner actions. Not built yet: shown quiet and disabled, never as primary buttons. */}
          {TIMETABLE_COMING_SOON ? (
            <>
            <p className="text-xs text-ink-muted sm:hidden">Exam dates, Add task and Timetable maker are coming soon.</p>
            <div className="hidden flex-wrap items-center gap-2 sm:flex" aria-label="Planner tools (coming soon)">
              {([
                ['Exam dates', 'event_upcoming'],
                ['Add task', 'add'],
                ['Timetable maker', 'auto_awesome'],
              ] as const).map(([label, icon]) => (
              <button
                key={label}
                type="button"
                disabled
                title={`${label} — coming soon`}
                className="inline-flex min-h-10 cursor-not-allowed items-center gap-1.5 rounded-lg border border-dashed border-border-subtle px-3 text-sm text-ink-muted"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">{icon}</span>
                <span>{label}</span>
                <span className="rounded bg-canvas-soft px-1.5 py-0.5 text-[11px] font-medium">Soon</span>
              </button>
              ))}
            </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btnGhost} onClick={() => setExamOpen(true)}>
                <span aria-hidden="true" className="material-symbols-outlined text-lg">event_upcoming</span>
                Exam dates
              </button>
              <button type="button" className={btnGhost} onClick={() => setEditing(newCustomTask())}>
                <span aria-hidden="true" className="material-symbols-outlined text-lg">add</span>
                Add task
              </button>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">auto_awesome</span>
                Timetable maker
              </button>
            </div>
          )}
        </div>

        {calendarMode === 'list' ? (
          <DashCard size="md" className="p-2 sm:p-3">
            {(() => {
              const rows = grid.filter((c) => c.inMonth && ((tasksByDate[c.iso] || []).length > 0 || crashDayByDate.get(c.iso)))
              if (rows.length === 0) {
                return (
                  <p className="px-3 py-10 text-center text-sm text-ink-muted">
                    Nothing planned in {monthLabel}. Use the arrows to see another month.
                  </p>
                )
              }
              return (
                <ul className="divide-y divide-border-subtle">
                  {rows.map((cell) => {
                    const ccDay = crashDayByDate.get(cell.iso) || null
                    const tasks = tasksByDate[cell.iso] || []
                    const done = tasks.filter((t) => t.done).length
                    const isSel = cell.iso === selected
                    const summary =
                      ccDay?.type === 'holiday'
                        ? ccDay.holidayTitle
                        : ccDay?.type === 'mock'
                        ? `Final weekly mock test · ${ccDay.mockScope}`
                        : ccDay?.type === 'sunday_practice'
                        ? `Weekly combined test · ${ccDay.mockScope}`
                        : tasks.map((t) => t.title.replace(/^([A-Za-z]+)\s–\s/, '$1: ')).join(' · ')
                    return (
                      <li key={cell.iso}>
                        <button
                          type="button"
                          onClick={() => handleSelectDate(cell.iso)}
                          aria-pressed={isSel}
                          className={`flex min-h-14 w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                            isSel ? 'bg-primary/8 ring-1 ring-primary' : 'hover:bg-canvas-soft'
                          }`}
                        >
                          <span className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg text-sm font-semibold tabular-nums ${cell.iso === today ? 'bg-primary text-white' : 'bg-canvas-soft text-ink-primary'}`}>
                            {cell.day}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-ink-primary" suppressHydrationWarning>
                              {formatDayHeading(cell.iso)}
                              {ccDay ? <span className="ml-2 text-xs font-normal text-ink-muted">Day {ccDay.dayNumber}</span> : null}
                            </span>
                            <span className="mt-0.5 line-clamp-2 text-xs text-ink-secondary">{summary}</span>
                          </span>
                          {tasks.length > 0 && (
                            <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${done === tasks.length ? 'bg-accent-sage text-white' : 'bg-canvas-soft text-ink-secondary'}`}>
                              {done}/{tasks.length}
                            </span>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )
            })()}
          </DashCard>
        ) : (
        <DashCard size="md" className="p-3 sm:p-5">
          <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-xs font-medium text-ink-muted">
            {WEEKDAYS.map((d) => (
              <span key={d}>
                <span className="sm:hidden">{d[0]}</span>
                <span className="hidden sm:inline">{d}</span>
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {grid.map((cell) => {
              const ccDay = crashDayByDate.get(cell.iso) || null
              const tasks = tasksByDate[cell.iso] || []
              const doneCount = tasks.filter((t) => t.done).length
              const allDone = tasks.length > 0 && doneCount === tasks.length
              const partialDone = doneCount > 0 && !allDone
              const isToday = cell.iso === today
              const isSel = cell.iso === selected
              const isHoliday = ccDay?.type === 'holiday'
              const isMockDay = ccDay?.type === 'mock'
              const isSundayPractice = ccDay?.type === 'sunday_practice'
              const customCount = tasks.filter((t) => !t.id.startsWith('cc-')).length

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => handleSelectDate(cell.iso)}
                  aria-pressed={isSel}
                  aria-label={`${formatDayHeading(cell.iso)}${ccDay ? `, Day ${ccDay.dayNumber}` : ''}${allDone ? ', completed' : ''}`}
                  className={[
                    'group relative flex min-h-20 cursor-pointer flex-col justify-between gap-1.5 rounded-xl border p-2 text-left transition-[border-color,background-color,box-shadow] duration-150 sm:min-h-28 sm:p-2.5',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm focus-visible:ring-offset-1',
                    allDone
                      ? 'border-accent-sage/60 bg-accent-sage-soft/55'
                      : isHoliday
                      ? 'border-border-subtle bg-canvas-soft/80'
                      : isMockDay
                      ? 'border-accent-warm/35 bg-accent-warm-soft/55'
                      : cell.inMonth
                      ? 'border-border-subtle bg-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] hover:border-border-strong hover:shadow-soft'
                      : 'border-border-subtle/60 bg-canvas-soft/45 text-ink-muted',
                    isSel ? 'ring-2 ring-primary border-primary shadow-soft' : '',
                  ].join(' ')}
                >
                  {/* Top row: date number + Crash Course Day badge / Done indicator */}
                  <div className="flex w-full items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={[
                          'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                          isToday
                            ? 'bg-primary text-white'
                            : allDone
                            ? 'bg-accent-sage text-white'
                            : cell.inMonth
                            ? 'text-ink-primary'
                            : 'text-ink-muted',
                        ].join(' ')}
                      >
                        {cell.day}
                      </span>
                      {ccDay && (
                        <span className="hidden rounded bg-canvas-soft px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-ink-secondary lg:inline">
                          Day {ccDay.dayNumber}
                        </span>
                      )}
                    </div>

                    {allDone ? (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-accent-sage px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        <span aria-hidden="true" className="material-symbols-outlined text-[13px] leading-none">
                          check
                        </span>
                        <span className="hidden sm:inline">Done</span>
                      </span>
                    ) : partialDone ? (
                      <span className="rounded bg-secondary/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-secondary">
                        {doneCount}/{tasks.length}
                      </span>
                    ) : null}
                  </div>

                  {/* Body summary */}
                  <div className="w-full space-y-1">
                    {isHoliday && ccDay ? (
                      <>
                        <span className="hidden truncate rounded-md bg-surface/80 px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary sm:block">
                          {ccDay.holidayTitle}
                        </span>
                        <span className="block text-[10px] font-medium text-ink-muted sm:hidden">Off</span>
                      </>
                    ) : isMockDay && ccDay ? (
                      <div className="space-y-0.5">
                        <span className="hidden truncate rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-medium text-white sm:block">
                          3-hr 80m mock
                        </span>
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-primary text-white sm:hidden" title="3-hr 80-mark mock"><span aria-hidden="true" className="material-symbols-outlined text-[14px] leading-none">quiz</span></span>
                        <span className="hidden truncate text-[10px] text-ink-secondary sm:block">
                          {ccDay.mockScope}
                        </span>
                      </div>
                    ) : isSundayPractice && ccDay ? (
                      <div className="space-y-0.5">
                        <span className={`hidden truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium sm:block ${SCHOLASTIC_TONES.amber.chip}`}>
                          Sunday test · 1h
                        </span>
                        <span className={`inline-flex h-5 w-5 items-center justify-center rounded border sm:hidden ${SCHOLASTIC_TONES.amber.iconBox}`} title="Sunday practice"><span aria-hidden="true" className="material-symbols-outlined text-[14px] leading-none">edit_note</span></span>
                        <span className="hidden truncate text-[10px] text-ink-secondary sm:block">
                          {ccDay.mockScope}
                        </span>
                      </div>
                    ) : tasks.length > 0 ? (
                      <>
                        <div className="hidden flex-col gap-0.5 sm:flex">
                          {tasks
                            .filter((t) => t.kind === 'lesson' || !t.id.startsWith('cc-'))
                            .slice(0, 2)
                            .map((t) => {
                              const subjTone = t.subject ? getSubjectTone(t.subject) : null
                              return (
                                <span
                                  key={t.id}
                                  className={`truncate rounded border px-1.5 py-0.5 text-[11px] ${
                                    subjTone ? subjTone.chip : KIND_META[t.kind].chip
                                  } ${t.done ? 'line-through opacity-70' : ''}`}
                                >
                                  {t.title.replace(/^([A-Za-z]+)\s–\s/, '$1: ')}
                                </span>
                              )
                            })}
                          <span className="text-[10px] text-ink-muted tabular-nums">
                            {ccDay
                              ? `${tasks.filter((t) => t.id.startsWith('cc-') && t.kind === 'lesson').length} classes${
                                  customCount > 0 ? ` · ${customCount} custom` : ''
                                }`
                              : `${tasks.length} planned`}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1 sm:hidden">
                          {tasks.slice(0, 6).map((t) => {
                            const subjTone = t.subject ? getSubjectTone(t.subject) : null
                            return (
                              <span
                                key={t.id}
                                className={`h-1.5 w-1.5 rounded-full ${
                                  t.done ? 'bg-accent-sage' : subjTone ? subjTone.dot : KIND_META[t.kind].dot
                                }`}
                              />
                            )
                          })}
                        </div>
                      </>
                    ) : null}
                  </div>
                </button>
              )
            })}
          </div>

          {/* Legend */}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-subtle pt-3 text-xs text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-primary" />
              Guided class
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-secondary" />
              Daily practice
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-accent-warm" />
              Revision / custom timetable
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-accent-sage" />
              Day completed
            </span>
          </div>
        </DashCard>
        )}
      </section>

      {/* ================================================= Selected Date Plan Breakdown */}
      <section ref={detailRef} id="selected-day-breakdown" aria-labelledby="day-heading" className="space-y-5">
        <SectionHeader
          title={
            <span id="day-heading" className="flex flex-wrap items-center gap-2.5">
              <span>
                {selectedCrashDay ? `Day ${selectedCrashDay.dayNumber}: ` : ''}
                {formatDayHeading(selected)}
              </span>
              {isDayCompletelyDone && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-accent-sage px-2.5 py-1 text-xs font-medium text-white">
                  <span aria-hidden="true" className="material-symbols-outlined text-sm">check_circle</span>
                  Day completed
                </span>
              )}
            </span>
          }
          description={
            selectedCrashDay?.type === 'holiday'
              ? `Scheduled holiday — ${selectedCrashDay.holidayTitle}`
              : dayTasks.length > 0
              ? `${dayDoneCount} of ${dayTasks.length} scheduled items completed.`
              : 'Nothing scheduled on this date yet.'
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={TIMETABLE_COMING_SOON}
                aria-disabled="true"
                onClick={() => {
                  if (!TIMETABLE_COMING_SOON) setEditing(newCustomTask())
                }}
                className="relative inline-flex min-h-10 cursor-not-allowed items-center gap-2 overflow-hidden rounded-lg border border-border-subtle bg-surface/80 px-3.5 py-2 text-sm font-medium text-ink-muted"
              >
                <span className="inline-flex items-center gap-1.5 blur-[1.5px] opacity-60">
                  <span aria-hidden="true" className="material-symbols-outlined text-lg">add</span>
                  <span>Add task</span>
                </span>
                <span className="relative z-10 rounded-md border border-border-subtle bg-surface/90 px-2 py-0.5 text-[11px] font-medium text-ink-primary backdrop-blur-sm">
                  Coming soon
                </span>
              </button>
              {dayTasks.length > 0 && !selectedDayLocked && (
                <button
                  type="button"
                  onClick={() => setAllDayDone(selected, !isDayCompletelyDone)}
                  className={isDayCompletelyDone ? btnGhost : btnPrimary}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-lg">
                    {isDayCompletelyDone ? 'restart_alt' : 'done_all'}
                  </span>
                  <span>{isDayCompletelyDone ? 'Mark day incomplete' : 'Mark all day items done'}</span>
                </button>
              )}
            </div>
          }
        />

        {selectedCrashDay?.type === 'holiday' && customTimetableTasks.length === 0 ? (
          <DashCard tone="soft" size="md" className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-accent-sage">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl">event_available</span>
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-ink-primary">{selectedCrashDay.holidayTitle}</h3>
              <p className="text-sm text-ink-secondary">
                No classes or mandatory practice sets are scheduled today. Review earlier lessons or open the study tools.
              </p>
            </div>
          </DashCard>
        ) : dayTasks.length === 0 ? (
          <DashCard size="md" className="space-y-3 text-center">
            <span aria-hidden="true" className="material-symbols-outlined text-3xl text-ink-muted">event_note</span>
            <p className="font-editorial text-xl text-ink-primary">No sessions on this date</p>
            <p className="mx-auto max-w-md text-sm text-ink-secondary">
              Jump directly to the 16 Dec 2026 – 29 Jan 2027 crash course dates.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={TIMETABLE_COMING_SOON}
                aria-disabled="true"
                onClick={() => {
                  if (!TIMETABLE_COMING_SOON) setAiOpen(true)
                }}
                className="relative inline-flex min-h-10 cursor-not-allowed items-center gap-2 overflow-hidden rounded-lg border border-primary/25 bg-primary/80 px-4 py-2 text-sm font-medium text-white"
              >
                <span className="inline-flex items-center gap-1.5 blur-[1.5px] opacity-65">
                  <span aria-hidden="true" className="material-symbols-outlined text-lg">auto_awesome</span>
                  <span>Build timetable</span>
                </span>
                <span className="relative z-10 rounded-md border border-white/30 bg-white/20 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                  Coming soon
                </span>
              </button>
              <button
                type="button"
                className={btnGhost}
                onClick={() => {
                  setMonth(new Date(2026, 11, 1))
                  setSelected(CRASH_COURSE_START_ISO)
                }}
              >
                Jump to 16 Dec 2026
              </button>
            </div>
          </DashCard>
        ) : (
          <div className="space-y-6">
            {/* Crash Course Classes + Practice/Mocks */}
            {(crashClassTasks.length > 0 || crashQuestionAndMockTasks.length > 0) && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {crashClassTasks.length > 0 && (
                  <div className={`space-y-3 ${crashQuestionAndMockTasks.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
                    <h3 className="text-base font-semibold text-ink-primary">
                      Scheduled classes ({crashClassTasks.filter((t) => t.done).length}/{crashClassTasks.length} done)
                    </h3>
                    <ol className="space-y-3">
                      {crashClassTasks.map((t) => {
                        const unlock = evaluateCrashDayUnlock({
                          dayNumber: selectedCrashDay?.dayNumber ?? 1,
                          date: selected,
                          hasCrashCourse: hasCrashCourseAccess,
                          purchasedClassLevel: entitlement?.lockedClassLevel,
                          targetClassLevel: classLevel,
                          todayIso: today,
                          unlockAllCrashDays,
                        })
                        const explicitChapterOk = isTaskExplicitlyUnlocked(t)
                        const taskUnlocked = unlock.unlocked || explicitChapterOk
                        return (
                          <li key={t.id}>
                            <DashCard
                              size="sm"
                              className={`flex flex-col gap-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                                t.done ? 'border-accent-sage/40 bg-accent-sage-soft/35' : ''
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleDone(t.id)}
                                  disabled={selectedDayLocked && !explicitChapterOk}
                                  aria-pressed={t.done}
                                  aria-label={t.done ? `Mark "${t.title}" incomplete` : `Mark "${t.title}" done`}
                                  className={`mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center disabled:cursor-not-allowed disabled:opacity-40 justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                                    t.done
                                      ? 'border-accent-sage bg-accent-sage text-white'
                                      : 'border-border-strong bg-surface hover:border-accent-sage'
                                  }`}
                                >
                                  {t.done && <span aria-hidden="true" className="material-symbols-outlined text-base">check</span>}
                                </button>

                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-mono font-medium tabular-nums text-ink-secondary">
                                      {to12h(t.start)} – {to12h(endTime(t.start, t.durationMin))}
                                    </span>
                                    {t.subject && (
                                      <span className={`rounded-md border px-2 py-0.5 font-medium ${getSubjectTone(t.subject).chip}`}>
                                        {t.subject}
                                      </span>
                                    )}
                                  </div>
                                  <p className={`text-sm font-semibold text-ink-primary ${t.done ? 'line-through opacity-75' : ''}`}>
                                    {t.title}
                                  </p>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                                {taskUnlocked ? (
                                  <Link
                                    href={
                                      t.moduleId
                                        ? `/dashboard/${userId}/class/${t.moduleId}?crashcourse&day=${selectedCrashDay?.dayNumber ?? 1}`
                                        : `/dashboard/${userId}/class?crashcourse&day=${selectedCrashDay?.dayNumber ?? 1}`
                                    }
                                    className={t.done ? btnGhost : btnPrimary}
                                  >
                                    <span aria-hidden="true" className="material-symbols-outlined text-base">
                                      {t.done ? 'replay' : 'play_arrow'}
                                    </span>
                                    <span>{t.done ? 'Review class' : 'Start class'}</span>
                                  </Link>
                                ) : (
                                  <span
                                    title={unlock.message}
                                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas-soft/85 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs"
                                  >
                                    <span aria-hidden="true" className="material-symbols-outlined text-sm">lock</span>
                                    <span>
                                      {unlock.reason === 'crash_upgrade_required'
                                        ? 'Crash Course only'
                                        : unlock.reason === 'crash_before_date'
                                        ? `Coming soon · ${unlock.message.replace(/^Unlocks on\s*/i, '')}`
                                        : unlock.message}
                                    </span>
                                  </span>
                                )}
                              </div>
                            </DashCard>
                          </li>
                        )
                      })}
                    </ol>
                  </div>
                )}

                {crashQuestionAndMockTasks.length > 0 && (
                  <div className={`space-y-3 ${crashClassTasks.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'}`}>
                    <h3 className="text-base font-semibold text-ink-primary">
                      {selectedCrashDay?.type === 'mock'
                        ? `80-Mark Full Board Mock Exam (${crashQuestionAndMockTasks.filter((t) => t.done).length}/${crashQuestionAndMockTasks.length} done)`
                        : `Sunday Weekly Test · 1 Hr (${crashQuestionAndMockTasks.filter((t) => t.done).length}/${crashQuestionAndMockTasks.length} done)`}
                    </h3>
                    <ol className="space-y-3">
                      {crashQuestionAndMockTasks.map((t) => {
                        const isMock = t.kind === 'mock'
                        const isExamPaper = isMock || t.id.includes('sunday-practice') || t.id.includes('weekly-test')
                        const targetHref = isExamPaper
                          ? `/dashboard/${userId}/exam/${encodeURIComponent(t.id)}`
                          : `/dashboard/${userId}/practice`
                        const dayUnlock = evaluateCrashDayUnlock({
                          dayNumber: selectedCrashDay?.dayNumber ?? 1,
                          date: selected,
                          hasCrashCourse: hasCrashCourseAccess,
                          purchasedClassLevel: entitlement?.lockedClassLevel,
                          targetClassLevel: classLevel,
                          todayIso: today,
                          unlockAllCrashDays,
                        })
                        return (
                          <li key={t.id}>
                            <DashCard
                              size="sm"
                              className={`flex flex-col gap-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                                t.done ? 'border-accent-sage/40 bg-accent-sage-soft/35' : ''
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleDone(t.id)}
                                  disabled={selectedDayLocked}
                                  aria-pressed={t.done}
                                  aria-label={t.done ? `Mark "${t.title}" incomplete` : `Mark "${t.title}" done`}
                                  className={`mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center disabled:cursor-not-allowed disabled:opacity-40 justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm ${
                                    t.done
                                      ? 'border-accent-sage bg-accent-sage text-white'
                                      : 'border-border-strong bg-surface hover:border-accent-sage'
                                  }`}
                                >
                                  {t.done && <span aria-hidden="true" className="material-symbols-outlined text-base">check</span>}
                                </button>

                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-mono font-medium tabular-nums text-ink-secondary">
                                      {t.durationMin > 0 ? `${to12h(t.start)} (${t.durationMin} min)` : 'Untimed · No time limit'}
                                    </span>
                                    <span className={`rounded-md border px-2 py-0.5 font-medium ${KIND_META[t.kind].chip}`}>
                                      {isMock ? '3-hour test' : 'Questions'}
                                    </span>
                                  </div>
                                  <p className={`text-sm font-semibold text-ink-primary ${t.done ? 'line-through opacity-75' : ''}`}>
                                    {t.title}
                                  </p>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                                {dayUnlock.unlocked ? (
                                  <Link href={targetHref} prefetch={false} className={btnGhost}>
                                    <span>{isMock ? 'Open 3-hr test' : 'Solve set'}</span>
                                    <span aria-hidden="true" className="material-symbols-outlined text-base">arrow_forward</span>
                                  </Link>
                                ) : (
                                  <span className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas-soft/85 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs">
                                    <span aria-hidden="true" className="material-symbols-outlined text-sm">lock</span>
                                    <span>
                                      {dayUnlock.reason === 'crash_upgrade_required'
                                        ? 'Crash Course only'
                                        : dayUnlock.reason === 'crash_before_date'
                                        ? `Coming soon · ${dayUnlock.message.replace(/^Unlocks on\s*/i, '')}`
                                        : dayUnlock.message}
                                    </span>
                                  </span>
                                )}
                              </div>
                            </DashCard>
                          </li>
                        )
                      })}
                    </ol>
                  </div>
                )}
              </div>
            )}

            {/* Parallel Personal / Main Timetable Tasks */}
            {customTimetableTasks.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-base font-semibold text-ink-primary">
                  Personal &amp; syllabus timetable ({customTimetableTasks.filter((t) => t.done).length}/{customTimetableTasks.length} done)
                </h3>
                <ol className="space-y-3">
                  {customTimetableTasks.map((t) => {
                    const meta = KIND_META[t.kind]
                    const matchedChapter = t.moduleId ? chapters.find((c) => c.moduleId === t.moduleId) : null
                    const isMainBlocked =
                      Boolean(t.moduleId) &&
                      !mainLaunched &&
                      matchedChapter?.courseMode !== 'crash_course' &&
                      !isTaskExplicitlyUnlocked(t)
                    return (
                      <li key={t.id}>
                        <DashCard
                          size="sm"
                          className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${t.done ? 'opacity-75' : ''}`}
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <button
                              type="button"
                              onClick={() => toggleDone(t.id)}
                              aria-pressed={t.done}
                              aria-label={t.done ? `Mark "${t.title}" incomplete` : `Mark "${t.title}" done`}
                              className={`mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center disabled:cursor-not-allowed disabled:opacity-40 justify-center rounded-md border transition-colors ${
                                t.done ? 'border-accent-sage bg-accent-sage text-white' : 'border-border-strong bg-surface hover:border-accent-sage'
                              }`}
                            >
                              {t.done && <span aria-hidden="true" className="material-symbols-outlined text-base">check</span>}
                            </button>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-medium tabular-nums text-ink-secondary">
                                  {to12h(t.start)} – {to12h(endTime(t.start, t.durationMin))}
                                </span>
                                <span className={`rounded-md border px-2 py-0.5 font-medium ${meta.chip}`}>
                                  {meta.label}
                                </span>
                              </div>
                              <p className={`text-sm font-semibold text-ink-primary ${t.done ? 'line-through opacity-75' : ''}`}>
                                {t.title}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                            {t.moduleId && (
                              isMainBlocked ? (
                                <span className="rounded-lg border border-border-subtle bg-canvas-soft/85 px-3 py-1.5 text-xs font-medium text-ink-muted backdrop-blur-xs">
                                  Coming soon
                                </span>
                              ) : (
                                <Link href={`/dashboard/${userId}/class/${t.moduleId}`} className={btnPrimary}>
                                  <span aria-hidden="true" className="material-symbols-outlined text-base">play_arrow</span>
                                  <span>{t.done ? 'Review' : 'Start class'}</span>
                                </Link>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => setEditing(t)}
                              aria-label={`Edit "${t.title}"`}
                              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border-subtle text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                            >
                              <span aria-hidden="true" className="material-symbols-outlined text-lg">edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => removeTask(t.id)}
                              aria-label={`Delete "${t.title}"`}
                              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border-subtle text-ink-secondary hover:bg-canvas-soft hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm"
                            >
                              <span aria-hidden="true" className="material-symbols-outlined text-lg">delete</span>
                            </button>
                          </div>
                        </DashCard>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================= Restored Timetable Maker Dialogs */}
      <TaskDialog
        task={editing}
        chapters={chapters}
        onClose={() => setEditing(null)}
        onSave={upsertTask}
      />

      <ExamDialog
        open={examOpen}
        exams={state.exams}
        offDays={state.offDays}
        onClose={() => setExamOpen(false)}
        onSave={(exams, offDays) => {
          commit({ ...state, exams, offDays })
          setExamOpen(false)
        }}
      />

      <AiPlanDialog
        open={aiOpen}
        chapters={chapters}
        initialExams={state.exams}
        initialOffDays={state.offDays}
        initialDailyMinutes={state.dailyMinutes}
        initialStartTime={state.startTime}
        hasExistingPlan={state.tasks.some((t) => !t.id.startsWith('cc-'))}
        onClose={() => setAiOpen(false)}
        onGenerated={(generated, mode) => {
          const crashTasks = state.tasks.filter((t) => t.id.startsWith('cc-'))
          const existingCustom = state.tasks.filter((t) => !t.id.startsWith('cc-'))
          const keptDone = existingCustom.filter((t) => t.done || t.date < today)
          const nonCrashNew = generated.tasks
            .filter((t) => !t.id.startsWith('cc-'))
            .map((t) => ({ ...t, id: t.id.startsWith('custom-') ? t.id : `custom-${t.id}` }))

          const combinedCustom =
            mode === 'replace'
              ? [...keptDone, ...nonCrashNew]
              : [...existingCustom, ...nonCrashNew]

          commit({
            ...state,
            exams: generated.exams.length ? generated.exams : state.exams,
            offDays: generated.offDays,
            dailyMinutes: generated.dailyMinutes,
            startTime: generated.startTime,
            tasks: sortTasks([...crashTasks, ...combinedCustom]),
          })
          setAiOpen(false)
        }}
      />
    </div>
  )
}

function TaskDialog({
  task,
  chapters,
  onClose,
  onSave,
}: {
  task: ScheduleTask | null
  chapters: ScheduleChapter[]
  onClose: () => void
  onSave: (t: ScheduleTask) => void
}) {
  const [draft, setDraft] = useState<ScheduleTask | null>(task)
  useEffect(() => setDraft(task), [task])
  if (!draft) return null
  const set = <K extends keyof ScheduleTask>(k: K, v: ScheduleTask[K]) => setDraft({ ...draft, [k]: v })

  return (
    <Dialog open={!!task} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{draft.title ? 'Edit timetable task' : 'Add timetable task'}</DialogTitle>
          <DialogDescription>Schedule custom study, revision, flashcards, or syllabus tasks alongside your crash course.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.title.trim()) onSave({ ...draft, title: draft.title.trim() })
          }}
        >
          <label className="block space-y-1 text-sm">
            <span className="text-ink-secondary">Linked lesson (optional)</span>
            <select
              className={inputClass}
              value={draft.moduleId || ''}
              onChange={(e) => {
                const ch = chapters.find((c) => c.moduleId === e.target.value)
                setDraft({
                  ...draft,
                  moduleId: ch?.moduleId || null,
                  title: ch ? ch.title : draft.title,
                  subject: ch?.subject || draft.subject,
                })
              }}
            >
              <option value="">Custom study task</option>
              {chapters.map((c) => (
                <option key={c.moduleId} value={c.moduleId}>
                  {c.subject ? `${c.subject} · ` : ''}
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-ink-secondary">Title</span>
            <input className={inputClass} required value={draft.title} onChange={(e) => set('title', e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              <span className="text-ink-secondary">Type</span>
              <select className={inputClass} value={draft.kind} onChange={(e) => set('kind', e.target.value as TaskKind)}>
                {(Object.keys(KIND_META) as TaskKind[]).map((k) => (
                  <option key={k} value={k}>{KIND_META[k].label}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-ink-secondary">Date</span>
              <input type="date" className={inputClass} value={draft.date} onChange={(e) => set('date', e.target.value)} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-ink-secondary">Start time</span>
              <input type="time" className={inputClass} value={draft.start} onChange={(e) => set('start', e.target.value)} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-ink-secondary">Minutes</span>
              <input
                type="number"
                min={5}
                max={240}
                step={5}
                className={inputClass}
                value={draft.durationMin}
                onChange={(e) => set('durationMin', Math.max(5, Number(e.target.value) || 30))}
              />
            </label>
          </div>
          <DialogFooter className="pt-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
            <button type="submit" className={btnPrimary}>Save task</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ExamDialog({
  open,
  exams,
  offDays,
  onClose,
  onSave,
}: {
  open: boolean
  exams: ExamEntry[]
  offDays: number[]
  onClose: () => void
  onSave: (exams: ExamEntry[], offDays: number[]) => void
}) {
  const [list, setList] = useState(exams)
  const [off, setOff] = useState(offDays)
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setList(exams.length ? exams : [{ id: uid(), name: '', date: addDays(todayIST(), 30) }])
      setOff(offDays)
    }
    wasOpenRef.current = open
  }, [open, exams, offDays])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Exam dates &amp; weekly off days</DialogTitle>
          <DialogDescription>Timetable maker paces custom revision around your exams and skips off days.</DialogDescription>
        </DialogHeader>
        <ExamListEditor list={list} setList={setList} />
        <OffDayPicker off={off} setOff={setOff} />
        <DialogFooter>
          <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => onSave(list.filter((e) => e.name.trim() && e.date), off)}
          >
            Save
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ExamListEditor({ list, setList }: { list: ExamEntry[]; setList: (l: ExamEntry[]) => void }) {
  return (
    <div className="space-y-2">
      {list.map((e, i) => (
        <div key={e.id} className="grid grid-cols-[1fr_9.5rem_auto] gap-2">
          <input
            className={inputClass}
            placeholder="e.g. Science final exam"
            value={e.name}
            onChange={(ev) => setList(list.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))}
          />
          <input
            type="date"
            className={inputClass}
            value={e.date}
            onChange={(ev) => setList(list.map((x, j) => (j === i ? { ...x, date: ev.target.value } : x)))}
          />
          <button
            type="button"
            className={btnGhost}
            aria-label="Remove exam"
            onClick={() => setList(list.filter((_, j) => j !== i))}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>
      ))}
      <button
        type="button"
        className={btnGhost}
        onClick={() => setList([...list, { id: uid(), name: '', date: addDays(todayIST(), 30) }])}
      >
        <span aria-hidden="true" className="material-symbols-outlined text-lg">add</span>
        Add exam
      </button>
    </div>
  )
}

function OffDayPicker({ off, setOff }: { off: number[]; setOff: (o: number[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm text-ink-secondary">Weekly off days</legend>
      <div className="flex flex-wrap gap-1.5">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const on = off.includes(d)
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              onClick={() => setOff(on ? off.filter((x) => x !== d) : [...off, d])}
              className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-medium transition-colors ${
                on ? 'border-ink-primary bg-ink-primary text-white' : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft'
              }`}
            >
              {WEEKDAY_FULL[d].slice(0, 3)}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

function AiPlanDialog({
  open,
  chapters,
  initialExams,
  initialOffDays,
  initialDailyMinutes,
  initialStartTime,
  hasExistingPlan,
  onClose,
  onGenerated,
}: {
  open: boolean
  chapters: ScheduleChapter[]
  initialExams: ExamEntry[]
  initialOffDays: number[]
  initialDailyMinutes?: number
  initialStartTime?: string
  hasExistingPlan: boolean
  onClose: () => void
  onGenerated: (s: ScheduleState, mode: 'replace' | 'append') => void
}) {
  const [step, setStep] = useState(0)
  const [prompt, setPrompt] = useState('')
  const [exams, setExams] = useState<ExamEntry[]>(initialExams)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [weakIds, setWeakIds] = useState<string[]>([])
  const [hours, setHours] = useState(2)
  const [startTime, setStartTime] = useState('07:30')
  const [off, setOff] = useState<number[]>(initialOffDays)
  const [mode, setMode] = useState<'replace' | 'append'>('replace')
  const [busy, setBusy] = useState(false)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setStep(0)
      setExams(initialExams.length ? initialExams : [{ id: uid(), name: 'Board exam', date: addDays(todayIST(), 30) }])
      setOff(initialOffDays)
      setHours(initialDailyMinutes ? Math.max(0.5, Math.min(6, Math.round((initialDailyMinutes / 60) * 2) / 2)) : 1.5)
      setStartTime(initialStartTime || '07:30')
      const uncompleted = chapters.filter((c) => !c.completed).map((c) => c.moduleId)
      setSelectedIds(uncompleted.length > 0 ? uncompleted : chapters.map((c) => c.moduleId))
      setWeakIds([])
    }
    wasOpenRef.current = open
  }, [open, initialExams, initialOffDays, initialDailyMinutes, initialStartTime, chapters])

  const pending = chapters.filter((c) => selectedIds.includes(c.moduleId))
  const steps = ['Goal', 'Exams', 'Chapters', 'Routine']
  const canNext =
    step === 1
      ? exams.some((e) => e.name.trim() && e.date)
      : step === 2
      ? pending.length > 0 || chapters.length === 0
      : true

  const generate = async () => {
    setBusy(true)
    const validExams = exams.filter((e) => e.name.trim() && e.date)
    const chapterPayload = pending.map((c) => ({
      title: c.title,
      subject: c.subject,
      moduleId: c.moduleId,
      weak: weakIds.includes(c.moduleId),
    }))
    const dailyMinutes = Math.round(hours * 60)

    try {
      const res = await fetch('/api/schedule/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          exams: validExams,
          chapters: chapterPayload,
          dailyMinutes,
          startTime,
          offDays: off,
          today: todayIST(),
        }),
      })
      const json = await res.json().catch(() => null)
      const normalized = json?.schedule ? normalizeScheduleState(json.schedule) : null
      if (res.ok && normalized && normalized.tasks.length > 0) {
        onGenerated(normalized, mode)
        setBusy(false)
        return
      }
    } catch {}

    const next = generateLocalPlan({
      prompt,
      exams: validExams,
      chapters: chapterPayload,
      dailyMinutes,
      startTime,
      offDays: off,
    })
    setBusy(false)
    onGenerated(next, mode)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span aria-hidden="true" className="material-symbols-outlined text-primary">auto_awesome</span>
            <span>Build personal timetable</span>
          </DialogTitle>
          <DialogDescription>
            Step {step + 1} of {steps.length} · {steps[step]}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-1.5" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s} className={`h-1 flex-1 rounded-full ${i <= step ? 'bg-primary' : 'bg-canvas-soft'}`} />
          ))}
        </div>

        <div className="min-h-56 space-y-4 py-2">
          {step === 0 && (
            <label className="block space-y-2 text-sm">
              <span className="text-ink-secondary">What should your timetable prioritize?</span>
              <textarea
                className={`${inputClass} h-32 resize-none py-2`}
                placeholder="e.g. Revise quadratic polynomials and force & motion in the morning alongside crash course."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <span className="flex flex-wrap gap-1.5">
                {['Finish 2 weeks early', 'More practice', 'Weekends light', 'Revise every Sunday'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPrompt((p) => (p ? `${p} ${s}.` : `${s}.`))}
                    className="cursor-pointer rounded-full border border-border-subtle bg-surface px-3 py-1 text-xs text-ink-secondary hover:bg-canvas-soft"
                  >
                    + {s}
                  </button>
                ))}
              </span>
            </label>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <p className="text-sm text-ink-secondary">Set your exam dates so revision is paced automatically.</p>
              <ExamListEditor list={exams} setList={setExams} />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-secondary">Select chapters or sessions for extra study slots</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    className="cursor-pointer font-medium text-primary underline"
                    onClick={() => setSelectedIds(chapters.map((c) => c.moduleId))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="cursor-pointer text-ink-muted underline"
                    onClick={() => setSelectedIds([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <ul className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-border-subtle p-1">
                {chapters.length === 0 && (
                  <li className="p-3 text-sm text-ink-muted">No syllabus chapters unlocked yet; custom revision blocks will still be generated.</li>
                )}
                {chapters.map((c) => {
                  const on = selectedIds.includes(c.moduleId)
                  const weak = weakIds.includes(c.moduleId)
                  return (
                    <li key={c.moduleId} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-canvas-soft">
                      <input
                        type="checkbox"
                        id={`tt-${c.moduleId}`}
                        checked={on}
                        onChange={() =>
                          setSelectedIds(on ? selectedIds.filter((x) => x !== c.moduleId) : [...selectedIds, c.moduleId])
                        }
                        className="h-4 w-4 cursor-pointer accent-[var(--color-primary,#0f766e)]"
                      />
                      <label htmlFor={`tt-${c.moduleId}`} className="min-w-0 flex-1 cursor-pointer truncate text-sm text-ink-primary">
                        {c.subject && <span className="text-ink-muted">{c.subject} · </span>}
                        {c.title}
                      </label>
                      <button
                        type="button"
                        aria-pressed={weak}
                        aria-label={`Mark ${c.title} as weak`}
                        onClick={() => setWeakIds(weak ? weakIds.filter((x) => x !== c.moduleId) : [...weakIds, c.moduleId])}
                        className={`material-symbols-outlined cursor-pointer text-lg ${weak ? 'text-accent-warm' : 'text-ink-muted hover:text-accent-warm'}`}
                        style={weak ? { fontVariationSettings: '"FILL" 1' } : undefined}
                      >
                        star
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-sm">
                  <span className="text-ink-secondary">Daily study hours</span>
                  <input
                    type="number"
                    min={0.5}
                    max={6}
                    step={0.5}
                    className={inputClass}
                    value={hours}
                    onChange={(e) => setHours(Math.min(6, Math.max(0.5, Number(e.target.value) || 1)))}
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="text-ink-secondary">Preferred start time</span>
                  <input type="time" className={inputClass} value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                </label>
              </div>
              <OffDayPicker off={off} setOff={setOff} />
              {hasExistingPlan && (
                <fieldset className="space-y-1.5 text-sm">
                  <legend className="text-ink-secondary">Existing custom timetable</legend>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                    Replace upcoming custom tasks (crash course stays intact)
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" checked={mode === 'append'} onChange={() => setMode('append')} />
                    Add alongside existing tasks
                  </label>
                </fieldset>
              )}
              <p className="rounded-lg bg-canvas-soft p-3 text-xs text-ink-secondary">
                {pending.length} items selected · {weakIds.length} prioritized · crash course schedule remains locked to its calendar dates.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          {step > 0 && (
            <button type="button" className={btnGhost} disabled={busy} onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          {step < steps.length - 1 ? (
            <button type="button" className={btnPrimary} disabled={!canNext} onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <button type="button" className={btnPrimary} disabled={busy} onClick={generate}>
              <span aria-hidden="true" className="material-symbols-outlined text-lg">auto_awesome</span>
              {busy ? 'Building timetable…' : 'Build timetable'}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

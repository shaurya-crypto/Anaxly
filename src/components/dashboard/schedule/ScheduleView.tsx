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
  ScheduleState,
  ScheduleSyncStatus,
  ScheduleTask,
  TaskKind,
  ExamEntry,
  KIND_META,
  MissedStrategy,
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
  todayISO,
  uid,
} from '@/lib/schedule/scheduleStore'

export interface ScheduleChapter {
  moduleId: string
  title: string
  subject?: string
  completed?: boolean
}

interface ScheduleViewProps {
  userId: string
  chapters: ScheduleChapter[]
  /** Active Supabase `student_study_plans` row hydrated on SSR via `dataCache`. */
  studyPlan?: StudyPlanData | null
  /** Exam date fallback (`student_study_plans.target_exam_date`). */
  planExamDate?: string | null
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const inputClass =
  'h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-ink-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'
const btnPrimary =
  'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm disabled:opacity-50'
const btnGhost =
  'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-sm font-medium text-ink-primary transition-colors hover:bg-canvas-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-warm'

function formatDayHeading(iso: string) {
  const d = fromISODate(iso)
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(d)
}

function formatShortDayMonth(iso: string) {
  const d = fromISODate(iso)
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(d)
}

function to12h(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  const suffix = (h || 0) >= 12 ? 'PM' : 'AM'
  return `${(((h || 0) + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${suffix}`
}

export function ScheduleView({ userId, chapters, studyPlan, planExamDate }: ScheduleViewProps) {
  const today = todayISO()
  const [state, setState] = useState<ScheduleState>(() =>
    getInitialScheduleSnapshot(userId, studyPlan, planExamDate)
  )
  const [hydrated, setHydrated] = useState(false)
  const [syncStatus, setSyncStatus] = useState<ScheduleSyncStatus>(() => getScheduleSyncStatus(userId))
  const [selected, setSelected] = useState(today)
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [editing, setEditing] = useState<ScheduleTask | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [examOpen, setExamOpen] = useState(false)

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
    const completedSet = new Set(completedModuleIdsKey ? completedModuleIdsKey.split(',') : [])
    const autoSynced = syncCompletedModulesIntoSchedule(reconciled, completedSet, todayISO())
    if (autoSynced) {
      const saved = saveSchedule(userId, autoSynced)
      setState(saved)
    } else {
      setState(reconciled)
    }
    setSyncStatus(getScheduleSyncStatus(userId))
    setHydrated(true)

    const unsubState = subscribeSchedule(userId, (next) => setState(next))
    const unsubStatus = subscribeScheduleSyncStatus(userId, (st) => setSyncStatus(st))
    return () => {
      unsubState()
      unsubStatus()
    }
  }, [userId, studyPlan, planExamDate, completedModuleIdsKey])

  const commit = (next: ScheduleState) => {
    const saved = saveSchedule(userId, next)
    setState(saved)
  }

  const tasksByDate = useMemo(() => {
    const map: Record<string, ScheduleTask[]> = {}
    for (const t of sortTasks(state.tasks)) (map[t.date] ||= []).push(t)
    return map
  }, [state.tasks])

  const examsByDate = useMemo(() => {
    const map: Record<string, ExamEntry[]> = {}
    for (const e of state.exams) (map[e.date] ||= []).push(e)
    return map
  }, [state.exams])

  const missed = hydrated ? getMissedTasks(state, today) : []
  const nextExam = [...state.exams].filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]
  const dayTasks = tasksByDate[selected] || []
  const dayDone = dayTasks.filter((t) => t.done).length
  const dayMinutes = dayTasks.filter((t) => t.kind !== 'break').reduce((s, t) => s + t.durationMin, 0)

  const weekStart = addDays(today, -((fromISODate(today).getDay() + 6) % 7))
  const weekTasks = state.tasks.filter((t) => t.date >= weekStart && t.date <= addDays(weekStart, 6) && t.kind !== 'break')
  const weekDone = weekTasks.filter((t) => t.done).length

  // ---------------------------------------------------------- calendar grid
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

  const toggleDone = (id: string) =>
    commit({ ...state, tasks: state.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) })
  const removeTask = (id: string) => commit({ ...state, tasks: state.tasks.filter((t) => t.id !== id) })
  const upsertTask = (task: ScheduleTask) => {
    const exists = state.tasks.some((t) => t.id === task.id)
    commit({
      ...state,
      tasks: sortTasks(exists ? state.tasks.map((t) => (t.id === task.id ? task : t)) : [...state.tasks, task]),
    })
    setEditing(null)
  }
  const fixMissed = (s: MissedStrategy) => commit(fixMissedTasks(state, s, today))

  const newTask = (): ScheduleTask => {
    const last = dayTasks[dayTasks.length - 1]
    return {
      id: uid(),
      date: selected,
      start: last ? endTime(last.start, last.durationMin + 10) : state.startTime || '17:00',
      durationMin: 30,
      title: '',
      kind: 'lesson',
      done: false,
    }
  }

  return (
    <div className="space-y-10">
      {/* ================================================= header strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <DashCard tone="primary" size="md" className="flex flex-col justify-between gap-4 sm:col-span-1">
          <div>
            <p className="text-sm text-white/75">Next exam</p>
            <p className="mt-1 font-editorial text-3xl leading-tight text-white">
              {nextExam ? nextExam.name : 'Not set'}
            </p>
            {nextExam && (
              <p className="mt-1 text-sm text-white/80" suppressHydrationWarning>
                {formatDayHeading(nextExam.date)} ·{' '}
                <span className="font-semibold">
                  {daysBetween(today, nextExam.date) === 0 ? 'today' : `${daysBetween(today, nextExam.date)} days left`}
                </span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setExamOpen(true)}
            className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-white ring-1 ring-white/30 hover:bg-white/10"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base">event_upcoming</span>
            Manage exams
          </button>
        </DashCard>

        <DashCard size="md" className="flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-ink-muted">This week</p>
            {hydrated && syncStatus !== 'idle' && (
              <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                <span
                  aria-hidden="true"
                  className={`material-symbols-outlined text-sm ${
                    syncStatus === 'saving'
                      ? 'animate-spin text-primary'
                      : syncStatus === 'synced'
                      ? 'text-secondary'
                      : 'text-accent-warm'
                  }`}
                >
                  {syncStatus === 'saving' ? 'sync' : syncStatus === 'synced' ? 'cloud_done' : 'cloud_off'}
                </span>
                <span>
                  {syncStatus === 'saving' ? 'Saving…' : syncStatus === 'synced' ? 'Synced' : 'Saved locally'}
                </span>
              </span>
            )}
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl font-semibold tabular-nums text-ink-primary">{weekDone}</span>
            <span className="text-sm text-ink-muted">of {weekTasks.length} tasks done</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-canvas-soft">
            <div
              className="h-full rounded-full bg-secondary transition-all"
              style={{ width: `${weekTasks.length ? Math.round((weekDone / weekTasks.length) * 100) : 0}%` }}
            />
          </div>
        </DashCard>

        <DashCard size="md" className="flex flex-col justify-between gap-3">
          <p className="text-sm text-ink-muted">Build your plan</p>
          <p className="text-sm text-ink-secondary">
            Answer a few questions and Anaxly lays out every day until your exam. You can edit anything after.
          </p>
          <button type="button" onClick={() => setAiOpen(true)} className={`${btnPrimary} w-fit`}>
            <span aria-hidden="true" className="material-symbols-outlined text-lg">auto_awesome</span>
            Generate with AI
          </button>
        </DashCard>
      </section>

      {/* ================================================= missed-day banner */}
      {missed.length > 0 && (
        <DashCard tone="soft" size="md" className="flex flex-col gap-4 border-accent-warm/40 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="material-symbols-outlined mt-0.5 text-2xl text-accent-warm">event_busy</span>
            <div>
              <p className="font-semibold text-ink-primary">
                You missed {missed.length} task{missed.length === 1 ? '' : 's'} on{' '}
                {new Set(missed.map((t) => t.date)).size} day{new Set(missed.map((t) => t.date)).size === 1 ? '' : 's'}
              </p>
              <p className="text-sm text-ink-secondary">No stress. Pick how to fit them back in before your exam.</p>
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

      {/* ================================================= calendar */}
      <section aria-labelledby="cal-heading" className="space-y-4">
        <SectionHeader
          title={<span id="cal-heading">Exam prep calendar</span>}
          description="Tap any day to see and edit its plan."
          action={
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={btnGhost}
                aria-label="Previous month"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">chevron_left</span>
              </button>
              <span className="min-w-36 text-center text-sm font-semibold text-ink-primary" suppressHydrationWarning>
                {monthLabel}
              </span>
              <button
                type="button"
                className={btnGhost}
                aria-label="Next month"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-lg">chevron_right</span>
              </button>
              <button
                type="button"
                className={`${btnGhost} hidden sm:inline-flex`}
                onClick={() => {
                  const d = new Date()
                  setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
                  setSelected(today)
                }}
              >
                Today
              </button>
            </div>
          }
        />

        <DashCard size="md" className="p-3 sm:p-5">
          <div className="grid grid-cols-7 gap-1 pb-2 text-center text-xs font-medium text-ink-muted">
            {WEEKDAYS.map((d) => (
              <span key={d}>
                <span className="sm:hidden">{d[0]}</span>
                <span className="hidden sm:inline">{d}</span>
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {grid.map((cell) => {
              const tasks = tasksByDate[cell.iso] || []
              const exams = examsByDate[cell.iso] || []
              const isToday = cell.iso === today
              const isSel = cell.iso === selected
              const allDone = tasks.length > 0 && tasks.every((t) => t.done)
              const hasMissed = cell.iso < today && tasks.some((t) => !t.done && t.kind !== 'break')
              const isOff = state.offDays.includes(fromISODate(cell.iso).getDay())
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelected(cell.iso)}
                  aria-pressed={isSel}
                  aria-label={`${formatDayHeading(cell.iso)}: ${tasks.length} tasks${exams.length ? `, exam: ${exams.map((e) => e.name).join(', ')}` : ''}`}
                  className={[
                    'group relative flex min-h-16 cursor-pointer flex-col items-stretch gap-1 rounded-lg border p-1.5 text-left transition-colors sm:min-h-24 sm:p-2',
                    cell.inMonth ? 'bg-surface' : 'bg-canvas-soft/60 text-ink-muted',
                    isSel ? 'border-primary ring-2 ring-primary/30' : 'border-border-subtle hover:border-ink-muted',
                    exams.length ? 'bg-accent-primary/5' : '',
                  ].join(' ')}
                >
                  <span className="flex items-center justify-between">
                    <span
                      className={[
                        'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                        isToday ? 'bg-primary text-white' : cell.inMonth ? 'text-ink-primary' : 'text-ink-muted',
                      ].join(' ')}
                    >
                      {cell.day}
                    </span>
                    {allDone && (
                      <span aria-hidden="true" className="material-symbols-outlined text-sm text-secondary">check_circle</span>
                    )}
                    {hasMissed && !allDone && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-warm" />}
                    {isOff && !tasks.length && <span className="text-[10px] text-ink-muted">off</span>}
                  </span>

                  {exams.map((e) => (
                    <span
                      key={e.id}
                      className="truncate rounded bg-primary px-1 py-0.5 text-[10px] font-semibold text-white sm:text-xs"
                    >
                      {e.name}
                    </span>
                  ))}

                  {/* desktop: chips, mobile: dots */}
                  <span className="hidden flex-col gap-0.5 sm:flex">
                    {tasks.slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        className={`truncate rounded border px-1 py-0.5 text-[11px] ${KIND_META[t.kind].chip} ${t.done ? 'line-through opacity-60' : ''}`}
                      >
                        {t.title}
                      </span>
                    ))}
                    {tasks.length > 2 && <span className="text-[11px] text-ink-muted">+{tasks.length - 2} more</span>}
                  </span>
                  <span className="flex flex-wrap gap-0.5 sm:hidden">
                    {tasks.slice(0, 4).map((t) => (
                      <span key={t.id} className={`h-1.5 w-1.5 rounded-full ${KIND_META[t.kind].dot}`} />
                    ))}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-border-subtle pt-3 text-xs text-ink-secondary">
            {(Object.keys(KIND_META) as TaskKind[]).filter((k) => k !== 'break').map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${KIND_META[k].dot}`} />
                {KIND_META[k].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent-warm" /> Missed
            </span>
          </div>
        </DashCard>
      </section>

      {/* ================================================= day plan */}
      <section aria-labelledby="day-heading" className="space-y-4">
        <SectionHeader
          title={<span id="day-heading">{selected === today ? "Today's plan" : 'Plan for the day'}</span>}
          description={
            <span suppressHydrationWarning>
              {formatDayHeading(selected)} · {dayTasks.length ? `${dayDone}/${dayTasks.length} done · ${dayMinutes} min` : 'Nothing planned yet'}
            </span>
          }
          action={
            <button type="button" className={btnGhost} onClick={() => setEditing(newTask())}>
              <span aria-hidden="true" className="material-symbols-outlined text-lg">add</span>
              Add task
            </button>
          }
        />

        {dayTasks.length === 0 ? (
          <DashCard size="md" className="space-y-3 text-center">
            <span aria-hidden="true" className="material-symbols-outlined text-3xl text-ink-muted">event_note</span>
            <p className="font-editorial text-xl text-ink-primary">
              {state.tasks.length ? 'A free day' : 'No schedule yet'}
            </p>
            <p className="mx-auto max-w-sm text-sm text-ink-secondary">
              {state.tasks.length
                ? 'Add a task yourself, or regenerate the plan with AI.'
                : 'Let AI build a day-by-day plan from your exam dates and chapters, or add tasks yourself.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={btnPrimary} onClick={() => setAiOpen(true)}>
                <span aria-hidden="true" className="material-symbols-outlined text-lg">auto_awesome</span>
                Generate with AI
              </button>
              <button type="button" className={btnGhost} onClick={() => setEditing(newTask())}>
                Add a task
              </button>
            </div>
          </DashCard>
        ) : (
          <ol className="relative space-y-3 border-l border-border-subtle pl-5 sm:pl-6">
            {dayTasks.map((t) => {
              const meta = KIND_META[t.kind]
              return (
                <li key={t.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[27px] top-5 h-3 w-3 rounded-full ring-4 ring-canvas sm:-left-[31px] ${t.done ? 'bg-secondary' : meta.dot}`}
                  />
                  <DashCard
                    size="sm"
                    className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${t.done ? 'opacity-70' : ''}`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleDone(t.id)}
                        aria-pressed={t.done}
                        aria-label={t.done ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
                        className={`mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors ${t.done ? 'border-secondary bg-secondary text-white' : 'border-border-strong hover:border-secondary'}`}
                      >
                        {t.done && <span aria-hidden="true" className="material-symbols-outlined text-base">check</span>}
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-medium text-ink-secondary">
                            {to12h(t.start)} – {to12h(endTime(t.start, t.durationMin))}
                          </span>
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${meta.chip}`}>
                            <span aria-hidden="true" className="material-symbols-outlined text-sm">{meta.icon}</span>
                            {meta.label}
                          </span>
                          {t.subject && <span className="text-ink-muted">{t.subject}</span>}
                          {t.rescheduledFrom && (
                            <span className="text-accent-warm">moved from {formatShortDayMonth(t.rescheduledFrom)}</span>
                          )}
                        </div>
                        <p className={`mt-1 font-semibold text-ink-primary ${t.done ? 'line-through' : ''}`}>{t.title}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                      {t.moduleId && (t.kind === 'lesson' || t.kind === 'practice') && !t.done && (
                        <Link
                          href={
                            t.kind === 'practice'
                              ? `/dashboard/${userId}/class/${t.moduleId}?mode=diagnostic`
                              : `/dashboard/${userId}/class/${t.moduleId}`
                          }
                          className={btnPrimary}
                        >
                          Start
                        </Link>
                      )}
                      <button type="button" className={btnGhost} aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}>
                        <span aria-hidden="true" className="material-symbols-outlined text-lg">edit</span>
                      </button>
                      <button type="button" className={btnGhost} aria-label={`Delete ${t.title}`} onClick={() => removeTask(t.id)}>
                        <span aria-hidden="true" className="material-symbols-outlined text-lg">delete</span>
                      </button>
                    </div>
                  </DashCard>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <TaskDialog task={editing} chapters={chapters} onClose={() => setEditing(null)} onSave={upsertTask} />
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
        hasExistingPlan={state.tasks.length > 0}
        onClose={() => setAiOpen(false)}
        onGenerated={(next, mode) => {
          const keepDone = state.tasks.filter((t) => t.done || t.date < today)
          commit(
            mode === 'replace'
              ? { ...next, tasks: sortTasks([...keepDone, ...next.tasks]) }
              : { ...next, tasks: sortTasks([...state.tasks, ...next.tasks]) }
          )
          setAiOpen(false)
          setSelected(today)
        }}
      />
    </div>
  )
}

// ======================================================================= dialogs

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
          <DialogTitle>{draft.title ? 'Edit task' : 'New task'}</DialogTitle>
          <DialogDescription>Set what to study, when and for how long.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.title.trim()) onSave({ ...draft, title: draft.title.trim() })
          }}
        >
          <label className="block space-y-1 text-sm">
            <span className="text-ink-secondary">Lesson / Chapter (optional)</span>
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
              <option value="">Custom task</option>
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
              <span className="text-ink-secondary">Start</span>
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
            <button type="submit" className={btnPrimary}>Save</button>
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
      setList(exams.length ? exams : [{ id: uid(), name: '', date: addDays(todayISO(), 30) }])
      setOff(offDays)
    }
    wasOpenRef.current = open
  }, [open, exams, offDays])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Exams &amp; study days</DialogTitle>
          <DialogDescription>Your plan counts down to these dates and skips your off days.</DialogDescription>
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
            placeholder="e.g. Maths mid-term"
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
        onClick={() => setList([...list, { id: uid(), name: '', date: addDays(todayISO(), 30) }])}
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
      <legend className="text-sm text-ink-secondary">Days you won&apos;t study</legend>
      <div className="flex flex-wrap gap-1.5">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const on = off.includes(d)
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              onClick={() => setOff(on ? off.filter((x) => x !== d) : [...off, d])}
              className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-medium transition-colors ${on ? 'border-ink-primary bg-ink-primary text-white' : 'border-border-subtle bg-surface text-ink-secondary hover:bg-canvas-soft'}`}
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
  const [startTime, setStartTime] = useState('17:00')
  const [off, setOff] = useState<number[]>(initialOffDays)
  const [mode, setMode] = useState<'replace' | 'append'>('replace')
  const [busy, setBusy] = useState(false)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setStep(0)
      setExams(initialExams.length ? initialExams : [{ id: uid(), name: 'Board exam', date: addDays(todayISO(), 30) }])
      setOff(initialOffDays)
      setHours(initialDailyMinutes ? Math.max(0.5, Math.min(6, Math.round((initialDailyMinutes / 60) * 2) / 2)) : 2)
      setStartTime(initialStartTime || '17:00')
      const uncompleted = chapters.filter((c) => !c.completed).map((c) => c.moduleId)
      setSelectedIds(uncompleted.length > 0 ? uncompleted : chapters.map((c) => c.moduleId))
      setWeakIds([])
    }
    wasOpenRef.current = open
  }, [open, initialExams, initialOffDays, initialDailyMinutes, initialStartTime, chapters])

  const pending = chapters.filter((c) => selectedIds.includes(c.moduleId))
  const steps = ['Your goal', 'Exams', 'Chapters', 'Routine']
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
          today: todayISO(),
        }),
      })
      const json = await res.json().catch(() => null)
      const normalized = json?.schedule ? normalizeScheduleState(json.schedule) : null
      if (res.ok && normalized && normalized.tasks.length > 0) {
        onGenerated(normalized, mode)
        setBusy(false)
        return
      }
    } catch {
      /* Fall back cleanly to instant deterministic planner below */
    }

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
            Plan my exam prep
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
              <span className="text-ink-secondary">Tell us what you need in your own words</span>
              <textarea
                className={`${inputClass} h-32 resize-none py-2`}
                placeholder="e.g. My maths half-yearly is on 15 Dec. I'm weak in polynomials and want weekends lighter."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <span className="flex flex-wrap gap-1.5">
                {['Finish syllabus 2 weeks early', 'More practice, less theory', 'Weekends light', 'Revise every Sunday'].map((s) => (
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
              <p className="text-sm text-ink-secondary">Add at least one upcoming exam date so we can pace your lessons.</p>
              <ExamListEditor list={exams} setList={setExams} />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-secondary">
                  Pick lessons to include — tap <span className="font-semibold">★</span> on topics you find tough
                </span>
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
                  <li className="p-3 text-sm text-ink-muted">Enroll in a subject first to pick lessons.</li>
                )}
                {chapters.map((c) => {
                  const on = selectedIds.includes(c.moduleId)
                  const weak = weakIds.includes(c.moduleId)
                  return (
                    <li key={c.moduleId} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-canvas-soft">
                      <input
                        type="checkbox"
                        id={`ch-${c.moduleId}`}
                        checked={on}
                        onChange={() =>
                          setSelectedIds(on ? selectedIds.filter((x) => x !== c.moduleId) : [...selectedIds, c.moduleId])
                        }
                        className="h-4 w-4 cursor-pointer accent-[var(--color-primary,#0f766e)]"
                      />
                      <label htmlFor={`ch-${c.moduleId}`} className="min-w-0 flex-1 cursor-pointer truncate text-sm text-ink-primary">
                        {c.subject && <span className="text-ink-muted">{c.subject} · </span>}
                        {c.title}
                        {c.completed && <span className="ml-1 text-xs text-secondary">(done)</span>}
                      </label>
                      <button
                        type="button"
                        aria-pressed={weak}
                        aria-label={`Mark ${c.title} as a weak chapter`}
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
                  <span className="text-ink-secondary">Hours per day</span>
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
                  <span className="text-ink-secondary">Usually start at</span>
                  <input type="time" className={inputClass} value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                </label>
              </div>
              <OffDayPicker off={off} setOff={setOff} />
              {hasExistingPlan && (
                <fieldset className="space-y-1.5 text-sm">
                  <legend className="text-ink-secondary">You already have a plan</legend>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                    Replace upcoming tasks (finished tasks are kept)
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" checked={mode === 'append'} onChange={() => setMode('append')} />
                    Add on top of my current plan
                  </label>
                </fieldset>
              )}
              <p className="rounded-lg bg-canvas-soft p-3 text-xs text-ink-secondary">
                {pending.length} lessons · {weakIds.length} marked weak · last 2 days before each exam are kept for revision and a mock test. Missed a day? We&apos;ll offer to fit it back in.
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
              {busy ? 'Building with AI…' : 'Build my plan'}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

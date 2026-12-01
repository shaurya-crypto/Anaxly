/**
 * Client-side schedule model + local persistence.
 *
 * The schedule UI reads/writes through these helpers only, so swapping the
 * localStorage backend for a Supabase table / server action later is a
 * one-file change.
 */

export type TaskKind = 'lesson' | 'practice' | 'revision' | 'flashcards' | 'mock' | 'break'

export interface ScheduleTask {
  id: string
  date: string // YYYY-MM-DD (local)
  start: string // HH:MM (24h)
  durationMin: number
  title: string
  subject?: string
  kind: TaskKind
  moduleId?: string | null
  done: boolean
  /** Set when the task was moved by the missed-day fixer. */
  rescheduledFrom?: string
}

export interface ExamEntry {
  id: string
  name: string
  date: string // YYYY-MM-DD
  subject?: string
}

export interface ScheduleState {
  tasks: ScheduleTask[]
  exams: ExamEntry[]
  /** Days the student never studies (0 = Sun … 6 = Sat). */
  offDays: number[]
  updatedAt: string
}

export const KIND_META: Record<TaskKind, { label: string; icon: string; chip: string; dot: string }> = {
  lesson: { label: 'Lesson', icon: 'menu_book', chip: 'bg-primary/10 text-primary border-primary/20', dot: 'bg-primary' },
  practice: { label: 'Practice', icon: 'edit_note', chip: 'bg-secondary/10 text-secondary border-secondary/20', dot: 'bg-secondary' },
  revision: { label: 'Revision', icon: 'history_edu', chip: 'bg-accent-sage/15 text-ink-primary border-accent-sage/30', dot: 'bg-accent-sage' },
  flashcards: { label: 'Flashcards', icon: 'style', chip: 'bg-accent-warm/15 text-ink-primary border-accent-warm/30', dot: 'bg-accent-warm' },
  mock: { label: 'Mock test', icon: 'quiz', chip: 'bg-ink-primary/10 text-ink-primary border-ink-primary/20', dot: 'bg-ink-primary' },
  break: { label: 'Break', icon: 'self_care', chip: 'bg-canvas-soft text-ink-muted border-border-subtle', dot: 'bg-ink-muted' },
}

const key = (userId: string) => `anaxly.schedule.v1.${userId}`

export function emptySchedule(): ScheduleState {
  return { tasks: [], exams: [], offDays: [], updatedAt: new Date().toISOString() }
}

export function loadSchedule(userId: string): ScheduleState | null {
  try {
    const raw = window.localStorage.getItem(key(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as ScheduleState
    if (!Array.isArray(parsed.tasks)) return null
    return { ...emptySchedule(), ...parsed }
  } catch {
    return null
  }
}

export function saveSchedule(userId: string, state: ScheduleState) {
  try {
    window.localStorage.setItem(key(userId), JSON.stringify({ ...state, updatedAt: new Date().toISOString() }))
  } catch {
    /* storage unavailable: schedule still works for this session */
  }
}

// ---------------------------------------------------------------- dates

export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function fromISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function addDays(iso: string, n: number): string {
  const d = fromISODate(iso)
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

export function todayISO(): string {
  return toISODate(new Date())
}

export function daysBetween(a: string, b: string): number {
  return Math.round((fromISODate(b).getTime() - fromISODate(a).getTime()) / 86_400_000)
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function sortTasks(tasks: ScheduleTask[]): ScheduleTask[] {
  return [...tasks].sort((a, b) => (a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date)))
}

export function endTime(start: string, durationMin: number): string {
  const [h, m] = start.split(':').map(Number)
  const total = h * 60 + m + durationMin
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------- missed-day fixer

/** Incomplete, non-break tasks dated before today. */
export function getMissedTasks(state: ScheduleState, today = todayISO()): ScheduleTask[] {
  return state.tasks.filter((t) => !t.done && t.kind !== 'break' && t.date < today)
}

function nextStudyDay(iso: string, offDays: number[]): string {
  let d = iso
  for (let i = 0; i < 14; i++) {
    if (!offDays.includes(fromISODate(d).getDay())) return d
    d = addDays(d, 1)
  }
  return d
}

export type MissedStrategy = 'spread' | 'shift' | 'drop'

/**
 * Fix missed tasks.
 * - spread: distribute missed tasks over upcoming study days (max 2 extra per day),
 *           placed after that day's last task, never past the nearest exam.
 * - shift:  push the whole remaining plan forward by the number of missed days.
 * - drop:   mark missed tasks as skipped (removed) and keep the plan as is.
 */
export function fixMissedTasks(state: ScheduleState, strategy: MissedStrategy, today = todayISO()): ScheduleState {
  const missed = sortTasks(getMissedTasks(state, today))
  if (missed.length === 0) return state
  const missedIds = new Set(missed.map((t) => t.id))
  const rest = state.tasks.filter((t) => !missedIds.has(t.id))

  if (strategy === 'drop') return { ...state, tasks: rest }

  if (strategy === 'shift') {
    const missedDays = new Set(missed.map((t) => t.date)).size
    const moved = missed.map((t, i) => ({
      ...t,
      rescheduledFrom: t.date,
      date: nextStudyDay(addDays(today, Math.floor(i / 3)), state.offDays),
    }))
    const shifted = rest.map((t) =>
      t.date >= today && !t.done ? { ...t, date: nextStudyDay(addDays(t.date, missedDays), state.offDays) } : t
    )
    return { ...state, tasks: sortTasks([...shifted, ...moved]) }
  }

  // spread
  const nearestExam = state.exams.map((e) => e.date).filter((d) => d >= today).sort()[0]
  const placed: ScheduleTask[] = []
  let cursor = nextStudyDay(today, state.offDays)
  let perDay = 0
  for (const t of missed) {
    if (perDay >= 2) {
      cursor = nextStudyDay(addDays(cursor, 1), state.offDays)
      perDay = 0
    }
    if (nearestExam && cursor >= nearestExam) cursor = nextStudyDay(today, state.offDays)
    const sameDay = [...rest, ...placed].filter((x) => x.date === cursor)
    const lastEnd = sameDay.length
      ? sortTasks(sameDay).map((x) => endTime(x.start, x.durationMin)).sort().slice(-1)[0]
      : '17:00'
    placed.push({ ...t, rescheduledFrom: t.date, date: cursor, start: lastEnd })
    perDay++
  }
  return { ...state, tasks: sortTasks([...rest, ...placed]) }
}

// ---------------------------------------------------------------- generator

export interface GeneratorInput {
  prompt: string
  exams: ExamEntry[]
  chapters: { title: string; subject?: string; moduleId?: string | null; weak?: boolean }[]
  dailyMinutes: number
  startTime: string
  offDays: number[]
}

/**
 * Deterministic local planner used until the AI endpoint is wired up.
 * Lessons are spaced across the days before the nearest exam, with practice
 * after each lesson, spaced revision (1 / 3 / 7 days) and a mock every 6th day.
 * Weak chapters get an extra practice block. Final 2 days before an exam are
 * revision + mock only.
 */
export function generateLocalPlan(input: GeneratorInput, today = todayISO()): ScheduleState {
  const exams = [...input.exams].sort((a, b) => a.date.localeCompare(b.date))
  const horizonEnd = exams[exams.length - 1]?.date || addDays(today, 28)
  const tasks: ScheduleTask[] = []
  const queue = [...input.chapters]
  const slotsPerDay = Math.max(1, Math.floor(input.dailyMinutes / 45))
  const revisionDue: Record<string, string[]> = {}

  let day = today
  let dayIndex = 0
  while (day <= horizonEnd && dayIndex < 120) {
    if (input.offDays.includes(fromISODate(day).getDay())) {
      day = addDays(day, 1)
      continue
    }
    const nextExam = exams.find((e) => e.date >= day)
    const isExamDay = exams.some((e) => e.date === day)
    const crunch = nextExam ? daysBetween(day, nextExam.date) <= 2 : false
    let clock = input.startTime
    const push = (t: Omit<ScheduleTask, 'id' | 'date' | 'start' | 'done'>) => {
      tasks.push({ ...t, id: uid(), date: day, start: clock, done: false })
      clock = endTime(clock, t.durationMin + 10)
    }

    if (isExamDay) {
      push({ title: `Exam: ${nextExam?.name || 'Exam'}`, kind: 'mock', durationMin: 30, subject: nextExam?.subject })
    } else if (crunch || queue.length === 0) {
      push({ title: `Rapid revision${nextExam ? ` for ${nextExam.name}` : ''}`, kind: 'revision', durationMin: 40 })
      push({ title: 'Formula & definition flashcards', kind: 'flashcards', durationMin: 20 })
      if (slotsPerDay > 1) push({ title: 'Timed board-pattern mock', kind: 'mock', durationMin: 60 })
    } else {
      for (let s = 0; s < slotsPerDay && queue.length; s++) {
        const ch = queue.shift()!
        push({ title: ch.title, subject: ch.subject, moduleId: ch.moduleId, kind: 'lesson', durationMin: 35 })
        push({ title: `Practice: ${ch.title}`, subject: ch.subject, moduleId: ch.moduleId, kind: 'practice', durationMin: ch.weak ? 30 : 20 })
        for (const gap of [1, 3, 7]) {
          const d = addDays(day, gap)
          ;(revisionDue[d] ||= []).push(ch.title)
        }
      }
      const due = revisionDue[day]
      if (due?.length) push({ title: `Revise: ${due.slice(0, 3).join(', ')}`, kind: 'flashcards', durationMin: 15 })
      if (dayIndex > 0 && dayIndex % 6 === 0) push({ title: 'Weekly mixed mock test', kind: 'mock', durationMin: 45 })
    }
    day = addDays(day, 1)
    dayIndex++
  }

  return { tasks, exams, offDays: input.offDays, updatedAt: new Date().toISOString() }
}

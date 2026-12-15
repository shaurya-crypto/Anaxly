/**
 * Multi-tier Schedule Store:
 *   Tier 1: In-memory Map (0ms synchronous reads & cross-component pub/sub)
 *   Tier 2: localStorage (`anaxly.schedule.v1.<userId>`) for offline & instant reload
 *   Tier 3: Supabase (`public.student_study_plans.plan_metadata.schedule`) via
 *           debounced write-through sync and SSR hydration reconciliation.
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
  dailyMinutes?: number
  startTime?: string
  updatedAt: string
}

export type ScheduleSyncStatus = 'idle' | 'saving' | 'synced' | 'offline'

export const KIND_META: Record<TaskKind, { label: string; icon: string; chip: string; dot: string }> = {
  lesson: { label: 'Lesson', icon: 'menu_book', chip: 'bg-primary/10 text-primary border-primary/20', dot: 'bg-primary' },
  practice: { label: 'Practice', icon: 'edit_note', chip: 'bg-secondary/10 text-secondary border-secondary/20', dot: 'bg-secondary' },
  revision: { label: 'Revision', icon: 'history_edu', chip: 'bg-accent-sage/15 text-ink-primary border-accent-sage/30', dot: 'bg-accent-sage' },
  flashcards: { label: 'Flashcards', icon: 'style', chip: 'bg-accent-warm/15 text-ink-primary border-accent-warm/30', dot: 'bg-accent-warm' },
  mock: { label: 'Mock test', icon: 'quiz', chip: 'bg-ink-primary/10 text-ink-primary border-ink-primary/20', dot: 'bg-ink-primary' },
  break: { label: 'Break', icon: 'self_care', chip: 'bg-canvas-soft text-ink-muted border-border-subtle', dot: 'bg-ink-muted' },
}

const storageKey = (userId: string) => `anaxly.schedule.v1.${userId}`

// Tier-1 memory cache + subscriber bus (shared across HomeExtras & ScheduleView)
const memoryStore = new Map<string, ScheduleState>()
const syncStatusStore = new Map<string, ScheduleSyncStatus>()
const stateListeners = new Map<string, Set<(state: ScheduleState) => void>>()
const statusListeners = new Map<string, Set<(status: ScheduleSyncStatus) => void>>()
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>()
const pendingPayloads = new Map<string, ScheduleState>()

let storageEventAttached = false

function ensureCrossTabListener() {
  if (storageEventAttached || typeof window === 'undefined') return
  storageEventAttached = true
  window.addEventListener('storage', (ev) => {
    if (!ev.key || !ev.key.startsWith('anaxly.schedule.v1.') || !ev.newValue) return
    const userId = ev.key.slice('anaxly.schedule.v1.'.length)
    const parsed = normalizeScheduleState(safeJsonParse(ev.newValue))
    if (!parsed) return
    memoryStore.set(userId, parsed)
    notifyStateListeners(userId, parsed)
  })
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingScheduleSyncs()
    }
  })
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function normalizeScheduleState(raw: any): ScheduleState | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) return null
  const tasks: ScheduleTask[] = raw.tasks
    .filter((t: any) => t && typeof t.title === 'string' && typeof t.date === 'string')
    .map((t: any) => ({
      id: typeof t.id === 'string' && t.id ? t.id : uid(),
      date: String(t.date).slice(0, 10),
      start: typeof t.start === 'string' && /^\d{2}:\d{2}$/.test(t.start) ? t.start : '17:00',
      durationMin: Math.max(5, Math.min(240, Number(t.durationMin) || 30)),
      title: String(t.title).trim(),
      subject: typeof t.subject === 'string' && t.subject.trim() ? t.subject.trim() : undefined,
      kind: (t.kind in KIND_META ? t.kind : 'lesson') as TaskKind,
      moduleId: typeof t.moduleId === 'string' && t.moduleId ? t.moduleId : null,
      done: Boolean(t.done),
      ...(typeof t.rescheduledFrom === 'string' && t.rescheduledFrom ? { rescheduledFrom: t.rescheduledFrom.slice(0, 10) } : {}),
    }))
  const exams: ExamEntry[] = Array.isArray(raw.exams)
    ? raw.exams
        .filter((e: any) => e && typeof e.name === 'string' && e.name.trim() && typeof e.date === 'string' && e.date)
        .map((e: any) => ({
          id: typeof e.id === 'string' && e.id ? e.id : uid(),
          name: String(e.name).trim(),
          date: String(e.date).slice(0, 10),
          ...(typeof e.subject === 'string' && e.subject.trim() ? { subject: e.subject.trim() } : {}),
        }))
    : []
  const offDays: number[] = Array.isArray(raw.offDays)
    ? Array.from(new Set(raw.offDays.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)))
    : []

  return {
    tasks: sortTasks(tasks),
    exams,
    offDays,
    ...(typeof raw.dailyMinutes === 'number' && raw.dailyMinutes > 0 ? { dailyMinutes: raw.dailyMinutes } : {}),
    ...(typeof raw.startTime === 'string' && /^\d{2}:\d{2}$/.test(raw.startTime) ? { startTime: raw.startTime } : {}),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date(0).toISOString(),
  }
}

function notifyStateListeners(userId: string, state: ScheduleState) {
  const subs = stateListeners.get(userId)
  if (!subs) return
  subs.forEach((fn) => {
    try {
      fn(state)
    } catch {}
  })
}

function setSyncStatus(userId: string, status: ScheduleSyncStatus) {
  syncStatusStore.set(userId, status)
  const subs = statusListeners.get(userId)
  if (!subs) return
  subs.forEach((fn) => {
    try {
      fn(status)
    } catch {}
  })
}

export function getScheduleSyncStatus(userId: string): ScheduleSyncStatus {
  return syncStatusStore.get(userId) || 'idle'
}

export function subscribeSchedule(userId: string, listener: (state: ScheduleState) => void): () => void {
  ensureCrossTabListener()
  let subs = stateListeners.get(userId)
  if (!subs) {
    subs = new Set()
    stateListeners.set(userId, subs)
  }
  subs.add(listener)
  return () => {
    subs?.delete(listener)
  }
}

export function subscribeScheduleSyncStatus(userId: string, listener: (status: ScheduleSyncStatus) => void): () => void {
  let subs = statusListeners.get(userId)
  if (!subs) {
    subs = new Set()
    statusListeners.set(userId, subs)
  }
  subs.add(listener)
  return () => {
    subs?.delete(listener)
  }
}

export function emptySchedule(): ScheduleState {
  return { tasks: [], exams: [], offDays: [], updatedAt: new Date(0).toISOString() }
}

/** Extracts persisted ScheduleState from a Supabase `student_study_plans` row if present. */
export function extractScheduleFromStudyPlan(studyPlan?: any | null): ScheduleState | null {
  if (!studyPlan || typeof studyPlan !== 'object') return null
  const rawSchedule = studyPlan.plan_metadata?.schedule
  const normalized = normalizeScheduleState(rawSchedule)
  if (normalized) {
    if (!normalized.dailyMinutes && typeof studyPlan.daily_study_minutes === 'number') {
      normalized.dailyMinutes = studyPlan.daily_study_minutes
    }
    if (normalized.exams.length === 0 && typeof studyPlan.target_exam_date === 'string' && studyPlan.target_exam_date) {
      normalized.exams = [{ id: 'plan-target-exam', name: 'Board exam', date: studyPlan.target_exam_date.slice(0, 10) }]
    }
    return normalized
  }
  return null
}

/** Builds an initial schedule state for SSR / first mount before localStorage runs. */
export function getInitialScheduleSnapshot(
  userId: string,
  studyPlan?: any | null,
  planExamDate?: string | null
): ScheduleState {
  const mem = userId ? memoryStore.get(userId) : null
  if (mem) return mem

  const fromPlan = extractScheduleFromStudyPlan(studyPlan)
  if (fromPlan) return fromPlan

  const examDate = planExamDate || studyPlan?.target_exam_date || null
  if (examDate) {
    return {
      ...emptySchedule(),
      exams: [{ id: 'plan-target-exam', name: 'Board exam', date: String(examDate).slice(0, 10) }],
      ...(typeof studyPlan?.daily_study_minutes === 'number' ? { dailyMinutes: studyPlan.daily_study_minutes } : {}),
    }
  }
  return emptySchedule()
}

export function loadSchedule(userId: string): ScheduleState | null {
  if (!userId) return null
  const mem = memoryStore.get(userId)
  if (mem) return mem
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    if (!raw) return null
    const parsed = normalizeScheduleState(safeJsonParse(raw))
    if (!parsed) return null
    memoryStore.set(userId, parsed)
    return parsed
  } catch {
    return null
  }
}

function writeLocalSchedule(userId: string, state: ScheduleState) {
  memoryStore.set(userId, state)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(state))
    } catch {
      /* storage unavailable: memoryStore still serves this session */
    }
  }
}

/**
 * Reconciles Tier-1/2 client schedule with Tier-3 Supabase `student_study_plans`
 * using `updatedAt` timestamps so edits from any device win cleanly without data loss.
 */
export function hydrateAndReconcileSchedule(
  userId: string,
  studyPlan?: any | null,
  planExamDate?: string | null
): ScheduleState {
  ensureCrossTabListener()
  const local = loadSchedule(userId)
  const remote = extractScheduleFromStudyPlan(studyPlan)

  if (local && remote) {
    const localTs = Date.parse(local.updatedAt || '') || 0
    const remoteTs = Date.parse(remote.updatedAt || '') || 0
    if (remoteTs > localTs) {
      writeLocalSchedule(userId, remote)
      setSyncStatus(userId, 'synced')
      return remote
    }
    if (localTs > remoteTs) {
      queueRemoteScheduleSync(userId, local)
      return local
    }
    setSyncStatus(userId, 'synced')
    return local
  }

  if (remote) {
    writeLocalSchedule(userId, remote)
    setSyncStatus(userId, 'synced')
    return remote
  }

  if (local) {
    if (local.tasks.length > 0 || local.exams.length > 0) {
      queueRemoteScheduleSync(userId, local)
    }
    return local
  }

  const seeded = getInitialScheduleSnapshot(userId, studyPlan, planExamDate)
  memoryStore.set(userId, seeded)
  return seeded
}

async function pushScheduleToSupabase(userId: string, state: ScheduleState): Promise<void> {
  if (typeof window === 'undefined' || !userId) return
  setSyncStatus(userId, 'saving')
  try {
    const res = await fetch('/api/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schedule: state }),
      keepalive: true,
    })
    if (!res.ok) {
      setSyncStatus(userId, 'offline')
      return
    }
    const json = await res.json().catch(() => null)
    if (json?.schedule) {
      const serverNormalized = normalizeScheduleState(json.schedule)
      const latestMem = memoryStore.get(userId)
      if (
        serverNormalized &&
        latestMem &&
        (Date.parse(serverNormalized.updatedAt) || 0) >= (Date.parse(latestMem.updatedAt) || 0)
      ) {
        writeLocalSchedule(userId, serverNormalized)
      }
    }
    setSyncStatus(userId, 'synced')
  } catch {
    setSyncStatus(userId, 'offline')
  }
}

function queueRemoteScheduleSync(userId: string, state: ScheduleState) {
  if (typeof window === 'undefined' || !userId) return
  pendingPayloads.set(userId, state)
  setSyncStatus(userId, 'saving')
  const prev = saveTimers.get(userId)
  if (prev) clearTimeout(prev)
  const timer = setTimeout(() => {
    saveTimers.delete(userId)
    const latest = pendingPayloads.get(userId)
    pendingPayloads.delete(userId)
    if (latest) {
      void pushScheduleToSupabase(userId, latest)
    }
  }, 300)
  saveTimers.set(userId, timer)
}

export function flushPendingScheduleSyncs() {
  for (const [userId, timer] of Array.from(saveTimers.entries())) {
    clearTimeout(timer)
    saveTimers.delete(userId)
    const latest = pendingPayloads.get(userId)
    pendingPayloads.delete(userId)
    if (latest) {
      void pushScheduleToSupabase(userId, latest)
    }
  }
}

export function saveSchedule(userId: string, state: ScheduleState, opts?: { syncRemote?: boolean }): ScheduleState {
  const stamped: ScheduleState = {
    ...state,
    tasks: sortTasks(state.tasks),
    updatedAt: new Date().toISOString(),
  }
  writeLocalSchedule(userId, stamped)
  notifyStateListeners(userId, stamped)
  if (opts?.syncRemote !== false) {
    queueRemoteScheduleSync(userId, stamped)
  }
  return stamped
}

/**
 * Marks scheduled lesson tasks as `done: true` automatically if the student
 * already completed that module in the classroom (`user_progress`).
 */
export function syncCompletedModulesIntoSchedule(
  state: ScheduleState,
  completedModuleIds: Set<string>,
  _today = todayISO()
): ScheduleState | null {
  if (completedModuleIds.size === 0 || state.tasks.length === 0) return null
  let changed = false
  const nextTasks = state.tasks.map((t) => {
    if (!t.done && t.kind === 'lesson' && t.moduleId && completedModuleIds.has(t.moduleId)) {
      changed = true
      return { ...t, done: true }
    }
    return t
  })
  return changed ? { ...state, tasks: nextTasks } : null
}

/**
 * Marks a matching Crash Course practice or mock task as `done: true`
 * right when a student submits a practice paper, mock exam, or quick practice deck.
 */
export function markPracticeScheduleTaskDone(
  userId: string,
  opts: { examKey?: string; title?: string; subject?: string; scorePercent?: number | null }
): boolean {
  if (typeof window === 'undefined' || !userId) return false
  const current = loadSchedule(userId)
  if (!current || current.tasks.length === 0) return false
  const targetKey = (opts.examKey || '').trim().toLowerCase()
  const titleWords = String(opts.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4)
  const subjLower = String(opts.subject || '').toLowerCase()
  let changed = false

  const nextTasks = current.tasks.map((t) => {
    if (t.done) return t
    const taskExamKey = (t as { examKey?: string }).examKey
    if (targetKey && taskExamKey && taskExamKey.toLowerCase() === targetKey) {
      changed = true
      return { ...t, done: true }
    }
    if (t.kind === 'practice' || t.kind === 'mock') {
      const tTitleLower = String(t.title || '').toLowerCase()
      const tSubjLower = String(t.subject || '').toLowerCase()
      const subjMatch = !subjLower || !tSubjLower || tSubjLower.includes(subjLower) || subjLower.includes(tSubjLower)
      const wordHits = titleWords.filter((w) => tTitleLower.includes(w)).length
      if (subjMatch && (wordHits >= 2 || (targetKey && t.id.toLowerCase().includes(targetKey)))) {
        changed = true
        return { ...t, done: true }
      }
    }
    return t
  })

  if (!changed) return false
  saveSchedule(userId, { ...current, tasks: nextTasks })
  return true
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
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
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
  const total = (h || 0) * 60 + (m || 0) + durationMin
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------- missed-day fixer

/** Incomplete personal/main tasks dated before today (Crash Course `cc-*` sessions stay fixed to calendar dates). */
export function getMissedTasks(state: ScheduleState, today = todayISO()): ScheduleTask[] {
  return state.tasks.filter((t) => !t.done && t.kind !== 'break' && !t.id.startsWith('cc-') && t.date < today)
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
      : state.startTime || '17:00'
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
 * Deterministic local planner (also serves as instant offline/rate-limit fallback for `/api/schedule/generate`).
 * Spaces lessons across days before the exam, pairs practice after each lesson, schedules
 * 1/3/7-day spaced revision, weekly mocks, and reserves final 2 pre-exam days for revision + mock.
 */
export function generateLocalPlan(input: GeneratorInput, today = todayISO()): ScheduleState {
  const exams = [...input.exams].sort((a, b) => a.date.localeCompare(b.date))
  const promptLower = (input.prompt || '').toLowerCase()
  const earlyWeeksMatch = promptLower.match(/(\d+)\s*week[s]?\s*early/)
  const earlyDays = earlyWeeksMatch ? Math.min(21, Number(earlyWeeksMatch[1]) * 7) : promptLower.includes('early') ? 7 : 0
  const morePractice = promptLower.includes('more practice')
  const weekendsLight = promptLower.includes('weekend') && promptLower.includes('light')
  const sundayRevise = promptLower.includes('revise every sunday') || promptLower.includes('sunday revis')

  const rawHorizon = exams[exams.length - 1]?.date || addDays(today, 28)
  const adjustedFinish = earlyDays > 0 && daysBetween(today, rawHorizon) > earlyDays + 4 ? addDays(rawHorizon, -earlyDays) : rawHorizon
  const horizonEnd = rawHorizon
  const tasks: ScheduleTask[] = []
  // Prioritize weak chapters slightly earlier so they get full 1/3/7-day spaced repetition cycles
  const queue = [...input.chapters].sort((a, b) => Number(Boolean(b.weak)) - Number(Boolean(a.weak)))
  const baseSlotsPerDay = Math.max(1, Math.floor(input.dailyMinutes / 45))
  const revisionDue: Record<string, string[]> = {}

  let day = today
  let dayIndex = 0
  while (day <= horizonEnd && dayIndex < 120) {
    const weekday = fromISODate(day).getDay()
    if (input.offDays.includes(weekday)) {
      day = addDays(day, 1)
      continue
    }
    const isWeekend = weekday === 0 || weekday === 6
    const slotsPerDay = weekendsLight && isWeekend ? 1 : baseSlotsPerDay
    const nextExam = exams.find((e) => e.date >= day)
    const isExamDay = exams.some((e) => e.date === day)
    const crunch = nextExam ? daysBetween(day, nextExam.date) <= 2 : false
    const pastEarlyTarget = day > adjustedFinish
    let clock = input.startTime || '17:00'
    const push = (t: Omit<ScheduleTask, 'id' | 'date' | 'start' | 'done'>) => {
      tasks.push({ ...t, id: uid(), date: day, start: clock, done: false })
      clock = endTime(clock, t.durationMin + 10)
    }

    if (isExamDay) {
      push({ title: `Exam: ${nextExam?.name || 'Board exam'}`, kind: 'mock', durationMin: 30, subject: nextExam?.subject })
    } else if (sundayRevise && weekday === 0) {
      push({ title: 'Sunday cumulative chapter revision', kind: 'revision', durationMin: 40 })
      push({ title: 'Formula & key theorem flashcards', kind: 'flashcards', durationMin: 20 })
    } else if (crunch || queue.length === 0 || pastEarlyTarget) {
      push({ title: `Rapid revision${nextExam ? ` for ${nextExam.name}` : ''}`, kind: 'revision', durationMin: 40, subject: nextExam?.subject })
      push({ title: 'Formula & definition flashcards', kind: 'flashcards', durationMin: 20, subject: nextExam?.subject })
      if (slotsPerDay > 1) push({ title: 'Timed board-pattern mock', kind: 'mock', durationMin: 60, subject: nextExam?.subject })
    } else {
      for (let s = 0; s < slotsPerDay && queue.length; s++) {
        const ch = queue.shift()!
        push({
          title: ch.title,
          subject: ch.subject,
          moduleId: ch.moduleId,
          kind: 'lesson',
          durationMin: morePractice ? 25 : 35,
        })
        push({
          title: `Practice: ${ch.title}`,
          subject: ch.subject,
          moduleId: ch.moduleId,
          kind: 'practice',
          durationMin: ch.weak ? (morePractice ? 40 : 30) : morePractice ? 30 : 20,
        })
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

  return {
    tasks,
    exams,
    offDays: input.offDays,
    dailyMinutes: input.dailyMinutes,
    startTime: input.startTime,
    updatedAt: new Date().toISOString(),
  }
}

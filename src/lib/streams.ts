export type StudentStreamId = 'pcm' | 'pcb' | 'commerce_maths' | 'commerce_no_maths'

export interface StudentStreamOption {
  id: StudentStreamId
  label: string
  shortLabel: string
  description: string
  subjects: string[]
  primarySubject: string
}

export const SENIOR_SECONDARY_STREAMS: StudentStreamOption[] = [
  {
    id: 'pcm',
    label: 'Science (PCM) — Physics, Chemistry, Mathematics',
    shortLabel: 'PCM',
    description: 'Physics, Chemistry & Mathematics',
    subjects: ['Physics', 'Chemistry', 'Mathematics'],
    primarySubject: 'Mathematics',
  },
  {
    id: 'pcb',
    label: 'Science (PCB) — Physics, Chemistry, Biology',
    shortLabel: 'PCB',
    description: 'Physics, Chemistry & Biology',
    subjects: ['Physics', 'Chemistry', 'Biology'],
    primarySubject: 'Biology',
  },
  {
    id: 'commerce_maths',
    label: 'Commerce (with Mathematics) — Accountancy, Business Studies, Economics, Maths',
    shortLabel: 'Commerce + Maths',
    description: 'Accountancy, Business Studies, Economics & Mathematics',
    subjects: ['Accountancy', 'Business Studies', 'Economics', 'Mathematics'],
    primarySubject: 'Accountancy',
  },
  {
    id: 'commerce_no_maths',
    label: 'Commerce (without Mathematics) — Accountancy, Business Studies, Economics',
    shortLabel: 'Commerce (No Maths)',
    description: 'Accountancy, Business Studies & Economics',
    subjects: ['Accountancy', 'Business Studies', 'Economics'],
    primarySubject: 'Accountancy',
  },
]

const STREAM_MAP = new Map<string, StudentStreamOption>(
  SENIOR_SECONDARY_STREAMS.map((s) => [s.id, s])
)

export function isSeniorSecondaryClass(classLevel?: string | null): boolean {
  const normalized = (classLevel || '').trim().toLowerCase()
  return normalized === 'class 11' || normalized === 'class 12' || normalized === '11' || normalized === '12'
}

export function normalizeStreamId(raw?: string | null): StudentStreamId | null {
  if (!raw) return null
  const key = raw.trim().toLowerCase()
  if (STREAM_MAP.has(key)) return key as StudentStreamId
  if (key.includes('pcb')) return 'pcb'
  if (key.includes('pcm')) return 'pcm'
  if (key.includes('commerce') && (key.includes('without') || key.includes('no_math') || key.includes('no math'))) {
    return 'commerce_no_maths'
  }
  if (key.includes('commerce')) return 'commerce_maths'
  return null
}

export function getStreamOption(raw?: string | null): StudentStreamOption | null {
  const id = normalizeStreamId(raw)
  return id ? STREAM_MAP.get(id) ?? null : null
}

function canonicalSubjectKey(subject?: string | null): string {
  const s = (subject || '').trim().toLowerCase()
  if (!s) return ''
  if (s === 'math' || s === 'maths' || s === 'mathematics' || s.includes('math')) return 'mathematics'
  if (s.includes('physics')) return 'physics'
  if (s.includes('chemistry') || s === 'chem') return 'chemistry'
  if (s.includes('biology') || s === 'bio') return 'biology'
  if (s.includes('account')) return 'accountancy'
  if (s.includes('business')) return 'business studies'
  if (s.includes('econom')) return 'economics'
  if (s.includes('science')) return 'science'
  return s
}

/**
 * Returns true if the given subject/category belongs to the student's selected Class 11/12 stream.
 * If the student is not in Class 11/12 or has no stream chosen yet, returns true so nothing is hidden.
 */
export function doesSubjectMatchStream(
  subject: string | null | undefined,
  streamId: string | null | undefined,
  classLevel?: string | null
): boolean {
  if (classLevel !== undefined && !isSeniorSecondaryClass(classLevel)) return true
  const option = getStreamOption(streamId)
  if (!option) return true
  const key = canonicalSubjectKey(subject)
  if (!key) return true
  const allowed = option.subjects.map((sub) => canonicalSubjectKey(sub))
  return allowed.includes(key)
}

/**
 * Infers a stream ID from saved profile strong_subjects if `profile.stream` is null.
 */
export function inferStreamFromSubjects(subjects?: string[] | null): StudentStreamId | null {
  if (!Array.isArray(subjects) || subjects.length === 0) return null
  const keys = new Set(subjects.map((s) => canonicalSubjectKey(s)))
  const hasMaths = keys.has('mathematics')
  const hasBio = keys.has('biology')
  const hasPhysics = keys.has('physics')
  const hasCommerce = keys.has('accountancy') || keys.has('business studies') || keys.has('economics')

  if (hasCommerce) return hasMaths ? 'commerce_maths' : 'commerce_no_maths'
  if (hasBio && !hasMaths) return 'pcb'
  if (hasPhysics && hasMaths) return 'pcm'
  return null
}

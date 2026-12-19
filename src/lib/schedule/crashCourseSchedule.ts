import type { ScheduleTask, ScheduleState } from './scheduleStore'
import { doesSubjectMatchStream, isSeniorSecondaryClass, normalizeStreamId } from '@/lib/streams'

export type CrashCourseDayType = 'class' | 'mock' | 'sunday_practice' | 'holiday'

export interface CrashCourseSessionSpec {
  subject: string
  chapterLabel: string
  sessionLabel?: string
}

export interface CrashCourseDaySpec {
  dayNumber: number // 1..45
  date: string // YYYY-MM-DD (2026-12-15 .. 2027-01-28)
  type: CrashCourseDayType
  holidayTitle?: string
  mockScope?: string
  sessions: CrashCourseSessionSpec[]
}

export interface ModuleCandidate {
  moduleId: string
  curriculumId?: string
  title: string
  subject?: string
  category?: string
  chapterTitle?: string
  completed?: boolean
  orderIndex?: number
  courseMode?: 'full_syllabus' | 'crash_course'
}

function cs(subject: string, chapterLabel: string, sessionLabel?: string): CrashCourseSessionSpec {
  return { subject, chapterLabel, sessionLabel }
}

/**
 * Verbatim 45-Day CBSE Crash Course Schedule
 * Shifted to start 16 December 2026 through 29 January 2027
 * (36 class days + 6 Sunday mocks/practice + 3 real holidays = 45 days).
 */
const RAW_CLASS_9_DAYS: CrashCourseDaySpec[] = [
  {
    dayNumber: 1,
    date: '2026-12-15',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 1: Orienting Yourself: The Use of Coordinates', 'Session 1 of 2'),
      cs('Science', 'Ch 1: Exploration: Entering the World of Secondary Science', 'Session 1 of 2'),
    ],
  },
  {
    dayNumber: 2,
    date: '2026-12-16',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 1: Orienting Yourself: The Use of Coordinates', 'Session 2 of 2'),
      cs('Science', 'Ch 1: Exploration: Entering the World of Secondary Science', 'Session 2 of 2'),
    ],
  },
  {
    dayNumber: 3,
    date: '2026-12-17',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 2: Introduction to Linear Polynomials', 'Session 1 of 3'),
      cs('Science', 'Ch 2: Cell: The Building Block of Life', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 4,
    date: '2026-12-18',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 2: Introduction to Linear Polynomials', 'Session 2 of 3'),
      cs('Science', 'Ch 2: Cell: The Building Block of Life', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 5,
    date: '2026-12-19',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 2: Introduction to Linear Polynomials', 'Session 3 of 3'),
      cs('Science', 'Ch 2: Cell: The Building Block of Life', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 6,
    date: '2026-12-20',
    type: 'sunday_practice',
    mockScope: 'Maths 1, 2 | Science 1, 2',
    sessions: [],
  },
  {
    dayNumber: 7,
    date: '2026-12-21',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 3: The World of Numbers', 'Session 1 of 3'),
      cs('Science', 'Ch 3: Tissues in Action', 'Session 1 of 2'),
    ],
  },
  {
    dayNumber: 8,
    date: '2026-12-22',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 3: The World of Numbers', 'Session 2 of 3'),
      cs('Science', 'Ch 3: Tissues in Action', 'Session 2 of 2'),
    ],
  },
  {
    dayNumber: 9,
    date: '2026-12-23',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 3: The World of Numbers', 'Session 3 of 3'),
      cs('Maths', 'Ch 4: Exploring Algebraic Identities', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 10,
    date: '2026-12-24',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 4: Exploring Algebraic Identities', 'Session 2 of 3'),
      cs('Science', 'Ch 4: Describing Motion Around Us', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 11,
    date: '2026-12-25',
    type: 'holiday',
    holidayTitle: 'Christmas (No Class)',
    sessions: [],
  },
  {
    dayNumber: 12,
    date: '2026-12-26',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 4: Exploring Algebraic Identities', 'Session 3 of 3'),
      cs('Science', 'Ch 4: Describing Motion Around Us', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 13,
    date: '2026-12-27',
    type: 'sunday_practice',
    mockScope: 'Maths 3, 4 | Science 3, 4',
    sessions: [],
  },
  {
    dayNumber: 14,
    date: '2026-12-28',
    type: 'class',
    sessions: [
      cs('Maths', "Ch 5: I'm Up and Down, and Round and Round", 'Session 1 of 3'),
      cs('Science', 'Ch 4: Describing Motion Around Us', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 15,
    date: '2026-12-29',
    type: 'class',
    sessions: [
      cs('Maths', "Ch 5: I'm Up and Down, and Round and Round", 'Session 2 of 3'),
      cs('Science', 'Ch 5: Exploring Mixtures and their Separation', 'Session 1 of 2'),
    ],
  },
  {
    dayNumber: 16,
    date: '2026-12-30',
    type: 'class',
    sessions: [
      cs('Maths', "Ch 5: I'm Up and Down, and Round and Round", 'Session 3 of 3'),
      cs('Science', 'Ch 5: Exploring Mixtures and their Separation', 'Session 2 of 2'),
    ],
  },
  {
    dayNumber: 17,
    date: '2026-12-31',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 6: Measuring Space: Perimeter and Area', 'Session 1 of 3'),
      cs('Science', 'Ch 6: How Forces Affect Motion', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 18,
    date: '2027-01-01',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 6: Measuring Space: Perimeter and Area', 'Session 2 of 3'),
      cs('Science', 'Ch 6: How Forces Affect Motion', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 19,
    date: '2027-01-02',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 6: Measuring Space: Perimeter and Area', 'Session 3 of 3'),
      cs('Science', 'Ch 6: How Forces Affect Motion', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 20,
    date: '2027-01-03',
    type: 'sunday_practice',
    mockScope: 'Maths 5, 6 | Science 4, 5, 6',
    sessions: [],
  },
  {
    dayNumber: 21,
    date: '2027-01-04',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 7: The Mathematics of Maybe: Introduction to Probability', 'Session 1 of 2'),
      cs('Science', 'Ch 7: Work, Energy, and Simple Machines', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 22,
    date: '2027-01-05',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 7: The Mathematics of Maybe: Introduction to Probability', 'Session 2 of 2'),
      cs('Science', 'Ch 7: Work, Energy, and Simple Machines', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 23,
    date: '2027-01-06',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 8: Predicting What Comes Next: Exploring Sequences and Progressions', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 24,
    date: '2027-01-07',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 8: Predicting What Comes Next: Exploring Sequences and Progressions', 'Session 2 of 3'),
      cs('Science', 'Ch 7: Work, Energy, and Simple Machines', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 25,
    date: '2027-01-08',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 8: Predicting What Comes Next: Exploring Sequences and Progressions', 'Session 3 of 3'),
      cs('Science', 'Ch 8: Journey Inside the Atom', 'Session 1 of 2'),
    ],
  },
  {
    dayNumber: 26,
    date: '2027-01-09',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 9: Propositions and their Converses', 'Session 1 of 2'),
      cs('Science', 'Ch 8: Journey Inside the Atom', 'Session 2 of 2'),
    ],
  },
  {
    dayNumber: 27,
    date: '2027-01-10',
    type: 'sunday_practice',
    mockScope: 'Maths 7, 8, 9 | Science 7, 8',
    sessions: [],
  },
  {
    dayNumber: 28,
    date: '2027-01-11',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 9: Propositions and their Converses', 'Session 2 of 2'),
      cs('Science', 'Ch 9: Atomic Foundations of Matter', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 29,
    date: '2027-01-12',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 10: How Quantities Combine: Understanding Data', 'Session 1 of 3'),
      cs('Science', 'Ch 9: Atomic Foundations of Matter', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 30,
    date: '2027-01-13',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 10: How Quantities Combine: Understanding Data', 'Session 2 of 3'),
      cs('Science', 'Ch 9: Atomic Foundations of Matter', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 31,
    date: '2027-01-14',
    type: 'holiday',
    holidayTitle: 'Makar Sankranti / Pongal (No Class)',
    sessions: [],
  },
  {
    dayNumber: 32,
    date: '2027-01-15',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 10: How Quantities Combine: Understanding Data', 'Session 3 of 3'),
      cs('Science', 'Ch 10: Sound Waves: Characteristics and Applications', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 33,
    date: '2027-01-16',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 11: The World of Algorithms', 'Session 1 of 2'),
      cs('Science', 'Ch 10: Sound Waves: Characteristics and Applications', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 34,
    date: '2027-01-17',
    type: 'sunday_practice',
    mockScope: 'Maths 9, 10, 11 | Science 9, 10',
    sessions: [],
  },
  {
    dayNumber: 35,
    date: '2027-01-18',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 11: The World of Algorithms', 'Session 2 of 2'),
      cs('Science', 'Ch 10: Sound Waves: Characteristics and Applications', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 36,
    date: '2027-01-19',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 12: Quadrilaterals', 'Session 1 of 3'),
      cs('Maths', 'Ch 12: Quadrilaterals', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 37,
    date: '2027-01-20',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 12: Quadrilaterals', 'Session 3 of 3'),
      cs('Science', 'Ch 11: Reproduction: How Life Continues', 'Session 1 of 3'),
    ],
  },
  {
    dayNumber: 38,
    date: '2027-01-21',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 13: Two Variables, One Line', 'Session 1 of 3'),
      cs('Science', 'Ch 11: Reproduction: How Life Continues', 'Session 2 of 3'),
    ],
  },
  {
    dayNumber: 39,
    date: '2027-01-22',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 13: Two Variables, One Line', 'Session 2 of 3'),
      cs('Science', 'Ch 11: Reproduction: How Life Continues', 'Session 3 of 3'),
    ],
  },
  {
    dayNumber: 40,
    date: '2027-01-23',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 13: Two Variables, One Line', 'Session 3 of 3'),
      cs('Science', 'Ch 12: Patterns in Life: Diversity and Classification', 'Session 1 of 2'),
    ],
  },
  {
    dayNumber: 41,
    date: '2027-01-24',
    type: 'sunday_practice',
    mockScope: 'Maths 11, 12, 13 | Science 10, 11, 12',
    sessions: [],
  },
  {
    dayNumber: 42,
    date: '2027-01-25',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 14: Math of Space: Surface Area and Volume', 'Session 1 of 3'),
      cs('Science', 'Ch 12: Patterns in Life: Diversity and Classification', 'Session 2 of 2'),
    ],
  },
  {
    dayNumber: 43,
    date: '2027-01-26',
    type: 'holiday',
    holidayTitle: 'Republic Day (No Class)',
    sessions: [],
  },
  {
    dayNumber: 44,
    date: '2027-01-27',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 14: Math of Space: Surface Area and Volume', 'Session 2 of 3'),
      cs('Science', 'Ch 13: Earth as a System: Energy, Matter, and Life', 'Session 1 of 2'),
    ],
  },
  {
    dayNumber: 45,
    date: '2027-01-28',
    type: 'class',
    sessions: [
      cs('Maths', 'Ch 14: Math of Space: Surface Area and Volume', 'Session 3 of 3'),
      cs('Science', 'Ch 13: Earth as a System: Energy, Matter, and Life', 'Session 2 of 2'),
    ],
  },
]

const HOLIDAY_BY_DATE = new Map<string, CrashCourseDaySpec>(
  RAW_CLASS_9_DAYS.filter((d) => d.type === 'holiday').map((d) => [d.date, d])
)

export const CLASS_9_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = (() => {
  const classQueue = RAW_CLASS_9_DAYS.filter((d) => d.type === 'class')
  const mockQueue = RAW_CLASS_9_DAYS.filter((d) => d.type === 'mock' || d.type === 'sunday_practice')
  let cIdx = 0
  let mIdx = 0
  const startMs = Date.UTC(2026, 11, 16) // 2026-12-16
  const shifted: CrashCourseDaySpec[] = []

  for (let i = 0; i < 45; i++) {
    const dt = new Date(startMs + i * 86_400_000)
    const dateIso = dt.toISOString().slice(0, 10)
    const dayNumber = i + 1

    const holiday = HOLIDAY_BY_DATE.get(dateIso)
    if (holiday) {
      shifted.push({ ...holiday, dayNumber, date: dateIso })
      continue
    }

    if (dt.getUTCDay() === 0 && mIdx < mockQueue.length) {
      const m = mockQueue[mIdx++]
      shifted.push({ ...m, dayNumber, date: dateIso })
      continue
    }

    if (cIdx < classQueue.length) {
      const c = classQueue[cIdx++]
      shifted.push({ ...c, dayNumber, date: dateIso })
    }
  }
  return shifted
})()

interface SubjectTrackChapter {
  label: string
  sessions: number
}

interface SubjectTrackSpec {
  subject: string
  chapters: SubjectTrackChapter[]
}

const ch = (label: string, sessions: number): SubjectTrackChapter => ({ label, sessions })

function canonicalScheduleSubject(subj: string): string {
  const s = (subj || '').trim().toLowerCase()
  if (!s) return ''
  if (s === 'math' || s === 'maths' || s === 'mathematics') return 'mathematics'
  if (s === 'science' || s === 'sci') return 'science'
  if (s === 'phy' || s === 'physics') return 'physics'
  if (s === 'chem' || s === 'chemistry') return 'chemistry'
  if (s === 'bio' || s === 'biology') return 'biology'
  if (s.includes('account')) return 'accountancy'
  if (s.includes('business')) return 'business studies'
  if (s.includes('econ')) return 'economics'
  return s
}

function buildWeekMockScope(daysSlice: CrashCourseDaySpec[]): string {
  const bySubj = new Map<string, string[]>()
  for (const d of daysSlice) {
    if (d.type !== 'class') continue
    for (const s of d.sessions) {
      const m = s.chapterLabel.match(/\bch\.?\s*(\d+)\b/i)
      const chTag = m ? m[1] : s.chapterLabel
      if (!bySubj.has(s.subject)) bySubj.set(s.subject, [])
      const arr = bySubj.get(s.subject)!
      if (!arr.includes(chTag)) arr.push(chTag)
    }
  }
  return Array.from(bySubj.entries())
    .map(([subj, nums]) => `${subj} ${nums.join(', ')}`)
    .join(' | ')
}

function buildScheduleDaysFromTracks(tracks: SubjectTrackSpec[]): CrashCourseDaySpec[] {
  const teachingDayIndices = CLASS_9_CRASH_COURSE_DAYS.map((d, i) => (d.type === 'class' ? i : -1)).filter(
    (i) => i >= 0
  )
  const sessionsByDayIdx = new Map<number, CrashCourseSessionSpec[]>()
  for (const idx of teachingDayIndices) sessionsByDayIdx.set(idx, [])

  for (const track of tracks) {
    const flat: CrashCourseSessionSpec[] = []
    for (const item of track.chapters) {
      const count = Math.max(1, item.sessions)
      for (let part = 1; part <= count; part++) {
        flat.push(cs(track.subject, item.label, `Session ${part} of ${count}`))
      }
    }
    const total = flat.length
    flat.forEach((sess, i) => {
      const slot = Math.min(
        teachingDayIndices.length - 1,
        Math.floor((i * teachingDayIndices.length) / Math.max(1, total))
      )
      sessionsByDayIdx.get(teachingDayIndices[slot])?.push(sess)
    })
  }

  let prevTestIdx = -1
  return CLASS_9_CRASH_COURSE_DAYS.map((base, idx) => {
    if (base.type === 'holiday') return base
    if (base.type === 'mock' || base.type === 'sunday_practice') {
      const slice = CLASS_9_CRASH_COURSE_DAYS.slice(prevTestIdx + 1, idx).map((d, rel) => ({
        ...d,
        sessions: sessionsByDayIdx.get(prevTestIdx + 1 + rel) || [],
      }))
      const scope = buildWeekMockScope(slice)
      prevTestIdx = idx
      return {
        ...base,
        mockScope: scope || base.mockScope,
        sessions: [],
      }
    }
    return {
      ...base,
      sessions: sessionsByDayIdx.get(idx) || [],
    }
  })
}

const CLASS_10_TRACKS: SubjectTrackSpec[] = [
  {
    subject: 'Maths',
    chapters: [
      ch('Ch 1: Real Numbers', 2),
      ch('Ch 2: Polynomials', 2),
      ch('Ch 3: Pair of Linear Equations in Two Variables', 3),
      ch('Ch 4: Quadratic Equations', 3),
      ch('Ch 5: Arithmetic Progressions', 3),
      ch('Ch 6: Triangles', 3),
      ch('Ch 7: Coordinate Geometry', 2),
      ch('Ch 8: Introduction to Trigonometry', 3),
      ch('Ch 9: Some Applications of Trigonometry', 2),
      ch('Ch 10: Circles', 2),
      ch('Ch 11: Areas Related to Circles', 2),
      ch('Ch 12: Surface Areas and Volumes', 2),
      ch('Ch 13: Statistics', 3),
      ch('Ch 14: Probability', 2),
    ],
  },
  {
    subject: 'Science',
    chapters: [
      ch('Ch 1: Chemical Reactions and Equations', 2),
      ch('Ch 2: Acids, Bases and Salts', 3),
      ch('Ch 3: Metals and Non-metals', 3),
      ch('Ch 4: Carbon and its Compounds', 3),
      ch('Ch 5: Life Processes', 3),
      ch('Ch 6: Control and Coordination', 2),
      ch('Ch 7: How do Organisms Reproduce?', 3),
      ch('Ch 8: Heredity', 2),
      ch('Ch 9: Light - Reflection and Refraction', 3),
      ch('Ch 10: The Human Eye and the Colourful World', 2),
      ch('Ch 11: Electricity', 3),
      ch('Ch 12: Magnetic Effects of Electric Current', 2),
      ch('Ch 13: Our Environment', 2),
    ],
  },
]

const CLASS_11_SCIENCE_TRACKS: SubjectTrackSpec[] = [
  {
    subject: 'Maths',
    chapters: [
      ch('Ch 1: Sets', 2),
      ch('Ch 2: Relations and Functions', 3),
      ch('Ch 3: Trigonometric Functions', 4),
      ch('Ch 4: Complex Numbers and Quadratic Equations', 2),
      ch('Ch 5: Linear Inequalities', 2),
      ch('Ch 6: Permutations and Combinations', 3),
      ch('Ch 7: Binomial Theorem', 2),
      ch('Ch 8: Sequences and Series', 3),
      ch('Ch 9: Straight Lines', 3),
      ch('Ch 10: Conic Sections', 4),
      ch('Ch 11: Introduction to Three Dimensional Geometry', 2),
      ch('Ch 12: Limits and Derivatives', 4),
      ch('Ch 13: Statistics', 3),
      ch('Ch 14: Probability', 2),
    ],
  },
  {
    subject: 'Physics',
    chapters: [
      ch('Ch 1: Units and Measurement', 2),
      ch('Ch 2: Motion in a Straight Line', 3),
      ch('Ch 3: Motion in a Plane', 3),
      ch('Ch 4: Laws of Motion', 3),
      ch('Ch 5: Work, Energy and Power', 3),
      ch('Ch 6: Systems of Particles and Rotational Motion', 4),
      ch('Ch 7: Gravitation', 3),
      ch('Ch 8: Mechanical Properties of Solids', 2),
      ch('Ch 9: Mechanical Properties of Fluids', 4),
      ch('Ch 10: Thermal Properties of Matter', 3),
      ch('Ch 11: Thermodynamics', 3),
      ch('Ch 12: Kinetic Theory', 2),
      ch('Ch 13: Oscillations', 2),
      ch('Ch 14: Waves', 3),
    ],
  },
  {
    subject: 'Chemistry',
    chapters: [
      ch('Ch 1: Some Basic Concepts of Chemistry', 3),
      ch('Ch 2: Structure of Atom', 4),
      ch('Ch 3: Classification of Elements and Periodicity in Properties', 3),
      ch('Ch 4: Chemical Bonding and Molecular Structure', 3),
      ch('Ch 5: Thermodynamics', 4),
      ch('Ch 6: Equilibrium', 4),
      ch('Ch 7: Redox Reactions', 2),
      ch('Ch 8: Organic Chemistry – Some Basic Principles and Techniques', 4),
      ch('Ch 9: Hydrocarbons', 4),
    ],
  },
  {
    subject: 'Biology',
    chapters: [
      ch('Ch 1: The Living World', 2),
      ch('Ch 2: Biological Classification', 3),
      ch('Ch 3: Plant Kingdom', 3),
      ch('Ch 4: Animal Kingdom', 4),
      ch('Ch 5: Morphology of Flowering Plants', 3),
      ch('Ch 6: Anatomy of Flowering Plants', 2),
      ch('Ch 7: Structural Organisation in Animals', 2),
      ch('Ch 8: Cell: The Unit of Life', 3),
      ch('Ch 9: Biomolecules', 3),
      ch('Ch 10: Cell Cycle and Cell Division', 3),
      ch('Ch 11: Photosynthesis in Higher Plants', 3),
      ch('Ch 12: Respiration in Plants', 3),
      ch('Ch 13: Plant Growth and Development', 3),
      ch('Ch 14: Breathing and Exchange of Gases', 3),
      ch('Ch 15: Body Fluids and Circulation', 3),
      ch('Ch 16: Excretory Products and their Elimination', 3),
      ch('Ch 17: Locomotion and Movement', 2),
      ch('Ch 18: Neural Control and Coordination', 2),
      ch('Ch 19: Chemical Coordination and Integration', 2),
    ],
  },
]

const CLASS_12_SCIENCE_TRACKS: SubjectTrackSpec[] = [
  {
    subject: 'Maths',
    chapters: [
      ch('Ch 1: Relations and Functions', 3),
      ch('Ch 2: Inverse Trigonometric Functions', 2),
      ch('Ch 3: Matrices', 3),
      ch('Ch 4: Determinants', 3),
      ch('Ch 5: Continuity and Differentiability', 4),
      ch('Ch 6: Application of Derivatives', 4),
      ch('Ch 7: Integrals', 4),
      ch('Ch 8: Application of Integrals', 2),
      ch('Ch 9: Differential Equations', 3),
      ch('Ch 10: Vector Algebra', 3),
      ch('Ch 11: Three Dimensional Geometry', 2),
      ch('Ch 12: Linear Programming', 2),
      ch('Ch 13: Probability', 3),
    ],
  },
  {
    subject: 'Physics',
    chapters: [
      ch('Ch 1: Electric Charges and Fields', 3),
      ch('Ch 2: Electrostatic Potential and Capacitance', 3),
      ch('Ch 3: Current Electricity', 3),
      ch('Ch 4: Moving Charges and Magnetism', 3),
      ch('Ch 5: Magnetism and Matter', 2),
      ch('Ch 6: Electromagnetic Induction', 2),
      ch('Ch 7: Alternating Current', 3),
      ch('Ch 8: Electromagnetic Waves', 2),
      ch('Ch 9: Ray Optics and Optical Instruments', 4),
      ch('Ch 10: Wave Optics', 3),
      ch('Ch 11: Dual Nature of Radiation and Matter', 2),
      ch('Ch 12: Atoms', 2),
      ch('Ch 13: Nuclei', 2),
      ch('Ch 14: Semiconductor Electronics: Materials, Devices and Simple Circuits', 3),
    ],
  },
  {
    subject: 'Chemistry',
    chapters: [
      ch('Ch 1: Solutions', 4),
      ch('Ch 2: Electrochemistry', 4),
      ch('Ch 3: Chemical Kinetics', 3),
      ch('Ch 4: The d- and f-Block Elements', 3),
      ch('Ch 5: Coordination Compounds', 3),
      ch('Ch 6: Haloalkanes and Haloarenes', 3),
      ch('Ch 7: Alcohols, Phenols and Ethers', 3),
      ch('Ch 8: Aldehydes, Ketones and Carboxylic Acids', 4),
      ch('Ch 9: Amines', 3),
      ch('Ch 10: Biomolecules', 3),
    ],
  },
  {
    subject: 'Biology',
    chapters: [
      ch('Ch 1: Sexual Reproduction in Flowering Plants', 4),
      ch('Ch 2: Human Reproduction', 3),
      ch('Ch 3: Reproductive Health', 2),
      ch('Ch 4: Principles of Inheritance and Variation', 4),
      ch('Ch 5: Molecular Basis of Inheritance', 4),
      ch('Ch 6: Evolution', 3),
      ch('Ch 7: Human Health and Disease', 4),
      ch('Ch 8: Microbes in Human Welfare', 3),
      ch('Ch 9: Biotechnology : Principles and Processes', 3),
      ch('Ch 10: Biotechnology and Its Applications', 3),
      ch('Ch 11: Organisms and Populations', 3),
      ch('Ch 12: Ecosystem', 3),
      ch('Ch 13: Biodiversity and Conservation', 2),
    ],
  },
]

const COMMERCE_11_TRACKS: SubjectTrackSpec[] = [
  {
    subject: 'Accountancy',
    chapters: [
      ch('Ch 1: Introduction to Accounting', 2),
      ch('Ch 2: Theory Base of Accounting', 3),
      ch('Ch 3: Recording of Transactions - I', 4),
      ch('Ch 4: Recording of Transactions - II', 4),
      ch('Ch 5: Bank Reconciliation Statement', 2),
      ch('Ch 6: Trial Balance and Rectification of Errors', 3),
      ch('Ch 7: Depreciation, Provisions and Reserves', 4),
      ch('Ch 8: Financial Statements - I', 3),
      ch('Ch 9: Financial Statements - II', 4),
    ],
  },
  {
    subject: 'Business Studies',
    chapters: [
      ch('Ch 1: Business, Trade and Commerce', 3),
      ch('Ch 2: Forms of Business Organisation', 4),
      ch('Ch 3: Private, Public and Global Enterprises', 3),
      ch('Ch 4: Business Services', 4),
      ch('Ch 5: Emerging Modes of Business', 2),
      ch('Ch 6: Social Responsibilities of Business and Business Ethics', 2),
      ch('Ch 7: Formation of a Company', 2),
      ch('Ch 8: Sources of Business Finance', 3),
      ch('Ch 9: MSME and Business Entrepreneurship', 2),
      ch('Ch 10: Internal Trade', 3),
      ch('Ch 11: International Business', 4),
    ],
  },
  {
    subject: 'Economics',
    chapters: [
      ch('Ch 1: Introduction', 2),
      ch('Ch 2: Collection of Data', 3),
      ch('Ch 3: Organisation of Data', 3),
      ch('Ch 4: Presentation of Data', 3),
      ch('Ch 5: Measures of Central Tendency', 4),
      ch('Ch 6: Correlation', 3),
      ch('Ch 7: Index Numbers', 3),
      ch('Ch 8: Use of Statistical Tools', 2),
      ch('Ch 9: Introduction to Microeconomics', 2),
      ch('Ch 10: Theory of Consumer Behaviour', 4),
      ch('Ch 11: Production and Costs', 4),
      ch('Ch 12: The Theory of the Firm under Perfect Competition', 4),
      ch('Ch 13: Market Equilibrium', 3),
    ],
  },
]

const COMMERCE_12_TRACKS: SubjectTrackSpec[] = [
  {
    subject: 'Accountancy',
    chapters: [
      ch('Ch 1: Accounting for Partnership: Basic Concepts', 4),
      ch('Ch 2: Reconstitution of a Partnership Firm – Admission of a Partner', 4),
      ch('Ch 3: Reconstitution of a Partnership Firm – Retirement/Death of a Partner', 4),
      ch('Ch 4: Dissolution of Partnership Firm', 3),
      ch('Ch 5: Accounting for Share Capital', 4),
      ch('Ch 6: Issue and Redemption of Debentures', 4),
      ch('Ch 7: Financial Statements of a Company', 3),
      ch('Ch 8: Analysis of Financial Statements', 3),
      ch('Ch 9: Accounting Ratios', 4),
      ch('Ch 10: Cash Flow Statement', 4),
    ],
  },
  {
    subject: 'Business Studies',
    chapters: [
      ch('Ch 1: Nature and Significance of Management', 3),
      ch('Ch 2: Principles of Management', 4),
      ch('Ch 3: Business Environment', 2),
      ch('Ch 4: Planning', 2),
      ch('Ch 5: Organising', 3),
      ch('Ch 6: Staffing', 3),
      ch('Ch 7: Directing', 4),
      ch('Ch 8: Controlling', 2),
      ch('Ch 9: Financial Management', 3),
      ch('Ch 10: Marketing', 4),
      ch('Ch 11: Consumer Protection', 2),
    ],
  },
  {
    subject: 'Economics',
    chapters: [
      ch('Ch 1: Introduction to Macroeconomics', 2),
      ch('Ch 2: National Income Accounting', 4),
      ch('Ch 3: Money and Banking', 3),
      ch('Ch 4: Determination of Income and Employment', 4),
      ch('Ch 5: Government Budget and the Economy', 3),
      ch('Ch 6: Open Economy Macroeconomics', 3),
      ch('Ch 7: Indian Economy on the Eve of Independence', 3),
      ch('Ch 8: Indian Economy 1950–1990', 3),
      ch('Ch 9: Liberalisation, Privatisation and Globalisation: An Appraisal', 4),
      ch('Ch 10: Human Capital Formation in India', 3),
      ch('Ch 11: Rural Development', 3),
      ch('Ch 12: Employment: Growth, Informalisation and Other Issues', 3),
      ch('Ch 13: Environment and Sustainable Development', 3),
      ch('Ch 14: Comparative Development Experiences of India and Its Neighbours', 4),
    ],
  },
]

export const CLASS_10_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks(CLASS_10_TRACKS)
export const CLASS_11_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks(CLASS_11_SCIENCE_TRACKS)
export const CLASS_12_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks(CLASS_12_SCIENCE_TRACKS)
const CLASS_11_COMMERCE_MATHS_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks([
  ...COMMERCE_11_TRACKS,
  CLASS_11_SCIENCE_TRACKS[0],
])
const CLASS_11_COMMERCE_NO_MATHS_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks(COMMERCE_11_TRACKS)
const CLASS_12_COMMERCE_MATHS_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks([
  ...COMMERCE_12_TRACKS,
  CLASS_12_SCIENCE_TRACKS[0],
])
const CLASS_12_COMMERCE_NO_MATHS_DAYS: CrashCourseDaySpec[] = buildScheduleDaysFromTracks(COMMERCE_12_TRACKS)

function filterScienceDaysByStream(
  days: CrashCourseDaySpec[],
  streamId: string,
  classLevel?: string | null
): CrashCourseDaySpec[] {
  let prevTestIdx = -1
  const filteredSessions = days.map((day) =>
    day.type === 'class' ? day.sessions.filter((s) => doesSubjectMatchStream(s.subject, streamId, classLevel)) : []
  )
  return days.map((day, idx) => {
    if (day.type === 'holiday') return day
    if (day.type === 'mock' || day.type === 'sunday_practice') {
      const slice = days.slice(prevTestIdx + 1, idx).map((d, rel) => ({
        ...d,
        sessions: filteredSessions[prevTestIdx + 1 + rel] || [],
      }))
      const scope = buildWeekMockScope(slice)
      prevTestIdx = idx
      return {
        ...day,
        mockScope: scope || day.mockScope,
        sessions: [],
      }
    }
    const sessions = filteredSessions[idx]
    return {
      ...day,
      sessions: sessions.length > 0 ? sessions : day.sessions,
    }
  })
}

export function resolveEnrolledSubjectList(
  classLevel?: string | null,
  stream?: string | null,
  enrolledSubjects?: string[] | null
): string[] {
  const norm = (classLevel || '').toLowerCase()
  const streamId = normalizeStreamId(stream)
  let defaultSubjects: string[]
  if (!isSeniorSecondaryClass(classLevel)) {
    defaultSubjects = ['Maths', 'Science']
  } else if (streamId === 'commerce_no_maths') {
    defaultSubjects = ['Accountancy', 'Business Studies', 'Economics']
  } else if (streamId === 'commerce_maths') {
    defaultSubjects = ['Accountancy', 'Business Studies', 'Economics', 'Maths']
  } else if (streamId === 'pcb') {
    defaultSubjects = ['Physics', 'Chemistry', 'Biology']
  } else if (streamId === 'pcm') {
    defaultSubjects = ['Physics', 'Chemistry', 'Maths']
  } else {
    defaultSubjects = norm.includes('11') || norm.includes('12')
      ? ['Physics', 'Chemistry', 'Maths']
      : ['Maths', 'Science']
  }

  const rawEnrolled = Array.isArray(enrolledSubjects)
    ? enrolledSubjects.map((s) => String(s || '').trim()).filter(Boolean)
    : []
  if (rawEnrolled.length === 0) return defaultSubjects

  // Map canonical enrolled names in deterministic board order, plus any extra enrolled subjects
  const canonicalEnrolledMap = new Map<string, string>()
  for (const s of rawEnrolled) {
    const k = canonicalScheduleSubject(s)
    if (k && !canonicalEnrolledMap.has(k)) {
      canonicalEnrolledMap.set(k, s)
    }
  }
  const matchedDefaults = defaultSubjects.filter((s) => canonicalEnrolledMap.has(canonicalScheduleSubject(s)))
  if (matchedDefaults.length > 0) {
    // Keep any extra enrolled subjects not already in defaultSubjects
    const seenKeys = new Set(matchedDefaults.map(canonicalScheduleSubject))
    const extras: string[] = []
    for (const [k, raw] of canonicalEnrolledMap.entries()) {
      if (!seenKeys.has(k) && doesSubjectMatchStream(raw, streamId, classLevel)) {
        seenKeys.add(k)
        extras.push(raw)
      }
    }
    return [...matchedDefaults, ...extras]
  }
  return Array.from(canonicalEnrolledMap.values())
}

function addIsoDays(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return dt.toISOString().slice(0, 10)
}

function subjectSlug(subj: string): string {
  return canonicalScheduleSubject(subj).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'subject'
}

export function buildSubjectMockExamKey(
  classLevel?: string | null,
  stream?: string | null,
  subject?: string | null
): string {
  const clsNorm = (classLevel || 'Class 9').toLowerCase()
  const classTag = clsNorm.includes('12')
    ? 'c12'
    : clsNorm.includes('11')
      ? 'c11'
      : clsNorm.includes('10')
        ? 'c10'
        : 'c9'
  const cohortStream = normalizeCohortStream(classLevel, stream)
  return `cc-${classTag}-${cohortStream}-mock-${subjectSlug(subject || 'general')}`
}

function buildSubjectMockDays(
  baseDays: CrashCourseDaySpec[],
  classLevel?: string | null,
  stream?: string | null,
  enrolledSubjects?: string[] | null
): CrashCourseDaySpec[] {
  const subjects = resolveEnrolledSubjectList(classLevel, stream, enrolledSubjects)
  const lastBaseDate = baseDays[baseDays.length - 1]?.date || '2027-01-29'
  let offset = 1
  const out: CrashCourseDaySpec[] = []
  for (let i = 0; i < subjects.length; i++) {
    const subj = subjects[i]
    let dt = addIsoDays(lastBaseDate, offset)
    while (HOLIDAY_BY_DATE.has(dt)) {
      offset++
      dt = addIsoDays(lastBaseDate, offset)
    }
    offset++
    out.push({
      dayNumber: baseDays.length + i + 1,
      date: dt,
      type: 'mock',
      mockScope: `${subj} (Full Syllabus · 80 Marks)`,
      sessions: [cs(subj, `${subj} Complete Syllabus`, 'Full 80-Mark 3-Hour Mock')],
    })
  }
  return out
}

export function getCrashCourseDays(
  classLevel?: string | null,
  stream?: string | null,
  enrolledSubjects?: string[] | null
): CrashCourseDaySpec[] {
  const norm = (classLevel || '').toLowerCase()
  const baseDays = norm.includes('12')
    ? CLASS_12_CRASH_COURSE_DAYS
    : norm.includes('11')
      ? CLASS_11_CRASH_COURSE_DAYS
      : norm.includes('10')
        ? CLASS_10_CRASH_COURSE_DAYS
        : CLASS_9_CRASH_COURSE_DAYS

  let syllabusDays = baseDays
  if (isSeniorSecondaryClass(classLevel)) {
    const streamId = normalizeStreamId(stream)
    if (streamId) {
      const isClass12 = norm.includes('12')
      if (streamId === 'commerce_maths') {
        syllabusDays = isClass12 ? CLASS_12_COMMERCE_MATHS_DAYS : CLASS_11_COMMERCE_MATHS_DAYS
      } else if (streamId === 'commerce_no_maths') {
        syllabusDays = isClass12 ? CLASS_12_COMMERCE_NO_MATHS_DAYS : CLASS_11_COMMERCE_NO_MATHS_DAYS
      } else {
        syllabusDays = filterScienceDaysByStream(baseDays, streamId, classLevel)
      }
    }
  }

  // Append 1 dedicated 3-hour 80-mark Mock Exam day per enrolled subject (strictly 1 per day)
  const mockDays = buildSubjectMockDays(syllabusDays, classLevel, stream, enrolledSubjects)
  return [...syllabusDays, ...mockDays]
}

export function getCrashCourseDayByDate(
  dateIso: string,
  classLevel?: string | null,
  stream?: string | null,
  enrolledSubjects?: string[] | null
): CrashCourseDaySpec | null {
  return getCrashCourseDays(classLevel, stream, enrolledSubjects).find((d) => d.date === dateIso) || null
}

function normalizeWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['the', 'and', 'for', 'session', 'part', 'class', 'chapter'].includes(w))
}

function extractSpecChapterNum(raw: string): number | null {
  const m = String(raw || '').match(/\b(?:ch(?:apter)?\.?\s*|unit\s*)0?(\d+)\b/i)
  return m ? Number(m[1]) : null
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function matchModuleForCrashSession(
  spec: CrashCourseSessionSpec,
  candidates: ModuleCandidate[]
): string | null {
  if (!candidates.length) return null
  const specSubjKey = canonicalScheduleSubject(spec.subject)
  const specWords = normalizeWords(spec.chapterLabel)
  const chNum = extractSpecChapterNum(spec.chapterLabel)

  const sessionIdxMatch = spec.sessionLabel?.match(/session\s*(\d+)/i)
  const sessionIdx = sessionIdxMatch ? Number(sessionIdxMatch[1]) : 1

  const subjectFiltered = candidates.filter((c) => {
    // Strictly inspect explicit category or subject prefix before chapter title so topics like
    // Chemistry "Biomolecules" never cross-match Biology.
    const rawSubj = c.category
      ? c.category
      : String(c.subject || '').replace(/\bch(?:apter)?\.?\s*\d+[\s\S]*$/i, '').trim()
    const candKey = canonicalScheduleSubject(rawSubj)
    if (candKey && specSubjKey) {
      return candKey === specSubjKey
    }
    const s = `${rawSubj} ${c.subject || ''}`.toLowerCase()
    if (specSubjKey === 'mathematics') return /\bmath|ganit/.test(s)
    if (specSubjKey === 'science') return /\bscien/.test(s)
    if (specSubjKey === 'physics') return /\bphys/.test(s)
    if (specSubjKey === 'chemistry') return /\bchem/.test(s)
    if (specSubjKey === 'biology') return /\bbio/.test(s)
    return s.includes(specSubjKey)
  })

  if (subjectFiltered.length === 0) return null

  // Prefer crash_course modules whenever available for this subject so full_syllabus modules never hijack session order
  const crashCandidates = subjectFiltered.filter((c) => c.courseMode === 'crash_course')
  const pool = crashCandidates.length > 0 ? crashCandidates : subjectFiltered

  // Group candidates by single curriculum/chapter before scoring so modules from different chapters never mix
  const byChapter = new Map<string, ModuleCandidate[]>()
  for (const cand of pool) {
    const chKey = String(cand.curriculumId || cand.chapterTitle || cand.subject || cand.moduleId)
    const arr = byChapter.get(chKey)
    if (arr) arr.push(cand)
    else byChapter.set(chKey, [cand])
  }

  let bestScore = -1
  let winningGroup: ModuleCandidate[] = []

  for (const group of byChapter.values()) {
    const rep = group[0]
    const chapterHay = `${rep.chapterTitle || ''} ${rep.category || rep.subject || ''}`.trim().toLowerCase()
    const hay = chapterHay || `${rep.title || ''}`.toLowerCase()
    const candChNum = extractSpecChapterNum(rep.chapterTitle || rep.subject || '')

    // Hard guard: never let Chapter 9 match Chapter 8 (e.g. "Atomic" vs "Atom")
    if (chNum !== null && candChNum !== null && candChNum !== chNum) {
      continue
    }

    let wordHits = 0
    for (const w of specWords) {
      if (new RegExp(`\\b${escapeRegExp(w)}\\b`, 'i').test(hay)) {
        wordHits++
      }
    }

    const chNumMatched = chNum !== null && candChNum === chNum
    const minWordHits = specWords.length >= 2 ? 2 : 1
    if (!chNumMatched && wordHits < minWordHits) {
      continue
    }

    const score =
      (chNumMatched ? 20 : 0) +
      wordHits * 4 +
      (rep.courseMode === 'crash_course' ? 2 : 0)

    if (score > bestScore) {
      bestScore = score
      winningGroup = group
    }
  }

  if (winningGroup.length > 0 && bestScore > 0) {
    const orderedGroup = [...winningGroup].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
    const idx = Math.min(orderedGroup.length - 1, Math.max(0, sessionIdx - 1))
    return orderedGroup[idx].moduleId
  }

  return null
}

export type CohortStreamKey =
  | 'general'
  | 'pcm'
  | 'pcb'
  | 'commerce_maths'
  | 'commerce_no_maths'

export const ALL_CRASH_COHORTS: ReadonlyArray<{ classLevel: string; stream: CohortStreamKey }> = [
  { classLevel: 'Class 9', stream: 'general' },
  { classLevel: 'Class 10', stream: 'general' },
  { classLevel: 'Class 11', stream: 'pcm' },
  { classLevel: 'Class 11', stream: 'pcb' },
  { classLevel: 'Class 11', stream: 'commerce_maths' },
  { classLevel: 'Class 11', stream: 'commerce_no_maths' },
  { classLevel: 'Class 12', stream: 'pcm' },
  { classLevel: 'Class 12', stream: 'pcb' },
  { classLevel: 'Class 12', stream: 'commerce_maths' },
  { classLevel: 'Class 12', stream: 'commerce_no_maths' },
]

export function normalizeCohortStream(
  classLevel?: string | null,
  stream?: string | null
): CohortStreamKey {
  if (!isSeniorSecondaryClass(classLevel)) return 'general'
  return normalizeStreamId(stream) || 'pcm'
}

export function buildWeeklyTestExamKey(
  classLevel?: string | null,
  stream?: string | null,
  dayNumber = 5
): string {
  const clsNorm = (classLevel || 'Class 9').toLowerCase()
  const classTag = clsNorm.includes('12')
    ? 'c12'
    : clsNorm.includes('11')
      ? 'c11'
      : clsNorm.includes('10')
        ? 'c10'
        : 'c9'
  const cohortStream = normalizeCohortStream(classLevel, stream)
  return `cc-${classTag}-${cohortStream}-d${String(dayNumber).padStart(2, '0')}-weekly-test`
}

export interface WeekTestChapterSpec {
  subject: string
  chapterLabel: string
  chapterNumber: number
}

export interface WeekTestScheduleInfo {
  examKey: string
  classLevel: string
  stream: CohortStreamKey
  dayNumber: number
  weekNumber: number
  scheduledDate: string
  isFinalMock: boolean
  isSubjectMock: boolean
  targetSubject: string | null
  subjects: string[]
  chapters: WeekTestChapterSpec[]
}

export function getScheduledWeeklyTestDays(
  classLevel?: string | null,
  stream?: string | null,
  enrolledSubjects?: string[] | null
): CrashCourseDaySpec[] {
  return getCrashCourseDays(classLevel, stream, enrolledSubjects).filter(
    (d) => d.type === 'sunday_practice' || d.type === 'mock'
  )
}

export function findCrashTestDayByExamKey(
  examKey: string,
  classLevel?: string | null,
  stream?: string | null,
  enrolledSubjects?: string[] | null
): CrashCourseDaySpec | null {
  const testDays = getScheduledWeeklyTestDays(classLevel, stream, enrolledSubjects)
  for (const d of testDays) {
    const key =
      d.type === 'mock'
        ? buildSubjectMockExamKey(classLevel, stream, d.sessions[0]?.subject)
        : buildWeeklyTestExamKey(classLevel, stream, d.dayNumber)
    if (key === examKey) return d
  }
  const dayMatch = examKey.match(/-d(\d{2})-/i)
  if (dayMatch) {
    const dayNum = Number(dayMatch[1])
    return testDays.find((d) => d.dayNumber === dayNum) || null
  }
  return null
}

/**
 * Collects chapters either for a Sunday 1-hour Weekly Combined Test (week's chapters across subjects)
 * OR for a dedicated 3-hour 80-mark Subject Mock Exam (full syllabus of that enrolled subject).
 */
export function getWeekChaptersForTestDay(
  classLevel?: string | null,
  stream?: string | null,
  testDayNumber?: number,
  enrolledSubjects?: string[] | null
): WeekTestScheduleInfo | null {
  const days = getCrashCourseDays(classLevel, stream, enrolledSubjects)
  const testDays = days.filter((d) => d.type === 'sunday_practice' || d.type === 'mock')
  const targetIdx =
    testDayNumber != null
      ? testDays.findIndex((d) => d.dayNumber === testDayNumber)
      : 0
  const resolvedIdx = targetIdx >= 0 ? targetIdx : 0
  const targetDay = testDays[resolvedIdx]
  if (!targetDay) return null

  const cohortStream = normalizeCohortStream(classLevel, stream)

  // Dedicated 3-hour 80-mark Subject Mock Exam (1 per enrolled subject, 1 per day)
  if (targetDay.type === 'mock') {
    const targetSubject = targetDay.sessions[0]?.subject || 'Mathematics'
    const targetCanon = canonicalScheduleSubject(targetSubject)
    const seen = new Set<string>()
    const chapters: WeekTestChapterSpec[] = []

    for (const d of days) {
      if (d.type !== 'class') continue
      for (const s of d.sessions) {
        if (canonicalScheduleSubject(s.subject) !== targetCanon) continue
        const key = `${s.subject}::${s.chapterLabel}`
        if (seen.has(key)) continue
        seen.add(key)
        const chMatch = s.chapterLabel.match(/ch\.?\s*(\d+)/i)
        chapters.push({
          subject: s.subject,
          chapterLabel: s.chapterLabel,
          chapterNumber: chMatch ? parseInt(chMatch[1], 10) : chapters.length + 1,
        })
      }
    }

    return {
      examKey: buildSubjectMockExamKey(classLevel, stream, targetSubject),
      classLevel: classLevel?.trim() || 'Class 9',
      stream: cohortStream,
      dayNumber: targetDay.dayNumber,
      weekNumber: resolvedIdx + 1,
      scheduledDate: targetDay.date,
      isFinalMock: true,
      isSubjectMock: true,
      targetSubject,
      subjects: [targetSubject],
      chapters,
    }
  }

  // Sunday 1-hour Combined Weekly Test (chapters taught during that week)
  const prevSundayIdx = days
    .slice(0, days.indexOf(targetDay))
    .reverse()
    .find((d) => d.type === 'sunday_practice')
  const prevTestDayNumber = prevSundayIdx ? prevSundayIdx.dayNumber : 0
  const weekClassDays = days.filter(
    (d) => d.type === 'class' && d.dayNumber > prevTestDayNumber && d.dayNumber < targetDay.dayNumber
  )

  const seen = new Set<string>()
  const chapters: WeekTestChapterSpec[] = []
  const subjectSet = new Set<string>()

  for (const d of weekClassDays) {
    for (const s of d.sessions) {
      const key = `${s.subject}::${s.chapterLabel}`
      subjectSet.add(s.subject)
      if (seen.has(key)) continue
      seen.add(key)
      const chMatch = s.chapterLabel.match(/ch\.?\s*(\d+)/i)
      chapters.push({
        subject: s.subject,
        chapterLabel: s.chapterLabel,
        chapterNumber: chMatch ? parseInt(chMatch[1], 10) : 1,
      })
    }
  }

  return {
    examKey: buildWeeklyTestExamKey(classLevel, stream, targetDay.dayNumber),
    classLevel: classLevel?.trim() || 'Class 9',
    stream: cohortStream,
    dayNumber: targetDay.dayNumber,
    weekNumber: resolvedIdx + 1,
    scheduledDate: targetDay.date,
    isFinalMock: false,
    isSubjectMock: false,
    targetSubject: null,
    subjects: Array.from(subjectSet),
    chapters,
  }
}

const SESSION_CLASS_TIMES = ['16:00', '17:00', '18:00', '19:00']

/**
 * Generates deterministic Crash Course tasks (weekday live classes + Sunday Weekly Combined Tests
 * generated from that week's chapters), preserving existing `done` state.
 */
export function buildCrashCourseTasks(opts: {
  classLevel?: string | null
  stream?: string | null
  enrolledSubjects?: string[] | null
  candidates?: ModuleCandidate[]
  existingTasks?: ScheduleTask[]
}): ScheduleTask[] {
  const inferredSubjects =
    opts.enrolledSubjects && opts.enrolledSubjects.length > 0
      ? opts.enrolledSubjects
      : Array.from(
          new Set(
            (opts.candidates || [])
              .map((c) => (c.category || c.subject || '').trim())
              .filter(Boolean)
          )
        )
  const days = getCrashCourseDays(opts.classLevel, opts.stream, inferredSubjects)
  const candidates = opts.candidates || []
  const doneById = new Map<string, boolean>()
  for (const t of opts.existingTasks || []) {
    doneById.set(t.id, Boolean(t.done))
  }
  const completedModuleSet = new Set(candidates.filter((c) => c.completed).map((c) => c.moduleId))
  const clsNorm = (opts.classLevel || 'Class 9').toLowerCase()
  const classTag = clsNorm.includes('12')
    ? 'c12'
    : clsNorm.includes('11')
      ? 'c11'
      : clsNorm.includes('10')
        ? 'c10'
        : 'c9'

  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  const generated: ScheduleTask[] = []

  for (const day of days) {
    if (day.type === 'holiday') continue
    const isFutureDay = day.date > todayIso

    if (day.type === 'sunday_practice' || day.type === 'mock') {
      const weekInfo = getWeekChaptersForTestDay(
        opts.classLevel,
        opts.stream,
        day.dayNumber,
        inferredSubjects
      )
      const isSubjectMock = day.type === 'mock'
      const mockSubject = weekInfo?.targetSubject || day.sessions[0]?.subject || 'All Subjects'
      const weeklyId =
        weekInfo?.examKey ||
        (isSubjectMock
          ? buildSubjectMockExamKey(opts.classLevel, opts.stream, mockSubject)
          : buildWeeklyTestExamKey(opts.classLevel, opts.stream, day.dayNumber))
      const weekNum = weekInfo?.weekNumber || 1
      generated.push({
        id: weeklyId,
        date: day.date,
        start: '10:00',
        durationMin: isSubjectMock ? 180 : 60,
        title: isSubjectMock
          ? `3-Hr Board Mock Exam · ${mockSubject} (80 Marks)`
          : `Sunday Weekly Test (Week ${weekNum}, Moderate–Hard): ${day.mockScope}`,
        subject: isSubjectMock ? mockSubject : 'All Subjects',
        kind: 'mock',
        moduleId: null,
        done: isFutureDay ? false : (doneById.get(weeklyId) ?? false),
      })
      continue
    }

    day.sessions.forEach((sess, idx) => {
      const modId = matchModuleForCrashSession(sess, candidates)
      const classId = `cc-${classTag}-d${String(day.dayNumber).padStart(2, '0')}-s${idx + 1}-class`
      const sessionSuffix = sess.sessionLabel ? ` (${sess.sessionLabel})` : ''
      const autoDoneClass = Boolean(modId && completedModuleSet.has(modId))

      generated.push({
        id: classId,
        date: day.date,
        start: SESSION_CLASS_TIMES[idx] || '18:30',
        durationMin: 45,
        title: `${sess.subject} – ${sess.chapterLabel}${sessionSuffix}`,
        subject: sess.subject,
        kind: 'lesson',
        moduleId: modId,
        // Real DB completion drives lesson status so future/unstarted days are never pre-marked done
        done: modId ? autoDoneClass : false,
      })
    })
  }

  // Keep any custom user-added tasks (non `cc-` prefix) alongside the crash course tasks
  const customTasks = (opts.existingTasks || []).filter((t) => !t.id.startsWith('cc-'))
  return [...generated, ...customTasks]
}

export function ensureCrashCourseInSchedule(
  state: ScheduleState,
  opts: {
    classLevel?: string | null
    stream?: string | null
    enrolledSubjects?: string[] | null
    candidates?: ModuleCandidate[]
  }
): ScheduleState {
  const mergedTasks = buildCrashCourseTasks({
    classLevel: opts.classLevel,
    stream: opts.stream,
    enrolledSubjects: opts.enrolledSubjects,
    candidates: opts.candidates,
    existingTasks: state.tasks,
  })
  return {
    ...state,
    tasks: mergedTasks,
  }
}

export const CRASH_COURSE_START_ISO = '2026-12-16'
export const CRASH_COURSE_END_ISO = '2027-02-02'

export function defaultCrashCourseSelectedDate(todayIso: string): string {
  if (todayIso < CRASH_COURSE_START_ISO) return CRASH_COURSE_START_ISO
  if (todayIso > CRASH_COURSE_END_ISO) return CRASH_COURSE_END_ISO
  return todayIso
}

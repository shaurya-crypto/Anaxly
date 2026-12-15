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
  title: string
  subject?: string
  chapterTitle?: string
  completed?: boolean
  orderIndex?: number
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
    type: 'mock',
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
const NEW_DAY_TO_ORIG_DAY = new Map<number, number>()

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
      NEW_DAY_TO_ORIG_DAY.set(dayNumber, holiday.dayNumber)
      shifted.push({ ...holiday, dayNumber, date: dateIso })
      continue
    }

    if (dt.getUTCDay() === 0 && mIdx < mockQueue.length) {
      const m = mockQueue[mIdx++]
      NEW_DAY_TO_ORIG_DAY.set(dayNumber, m.dayNumber)
      shifted.push({ ...m, dayNumber, date: dateIso })
      continue
    }

    if (cIdx < classQueue.length) {
      const c = classQueue[cIdx++]
      NEW_DAY_TO_ORIG_DAY.set(dayNumber, c.dayNumber)
      shifted.push({ ...c, dayNumber, date: dateIso })
    }
  }
  return shifted
})()

/**
 * Class 10 45-Day Crash Course Schedule (from CBSE_Class_10_Crash_Course_Schedule.pdf)
 */
const CLASS_10_DAILY_MAP: Record<number, { mock?: string; sessions?: CrashCourseSessionSpec[] }> = {
  1: { sessions: [cs('Maths', 'Ch 1: Real Numbers', 'Session 1 of 3'), cs('Science', 'Ch 1: Chemical Reactions and Equations', 'Session 1 of 3')] },
  2: { sessions: [cs('Maths', 'Ch 1: Real Numbers', 'Session 2 of 3'), cs('Maths', 'Ch 1: Real Numbers', 'Session 3 of 3'), cs('Science', 'Ch 1: Chemical Reactions and Equations', 'Session 2 of 3')] },
  3: { sessions: [cs('Maths', 'Ch 2: Polynomials', 'Session 1 of 3'), cs('Science', 'Ch 1: Chemical Reactions and Equations', 'Session 3 of 3')] },
  4: { sessions: [cs('Maths', 'Ch 2: Polynomials', 'Session 2 of 3'), cs('Science', 'Ch 2: Acids, Bases and Salts', 'Session 1 of 3')] },
  5: { sessions: [cs('Maths', 'Ch 2: Polynomials', 'Session 3 of 3'), cs('Science', 'Ch 2: Acids, Bases and Salts', 'Session 2 of 3'), cs('Science', 'Ch 2: Acids, Bases and Salts', 'Session 3 of 3')] },
  6: { mock: 'Maths 1, 2 | Science 1, 2' },
  7: { sessions: [cs('Maths', 'Ch 3: Pair of Linear Equations in Two Variables', 'Session 1 of 4'), cs('Maths', 'Ch 3: Pair of Linear Equations in Two Variables', 'Session 2 of 4'), cs('Science', 'Ch 3: Metals and Non-metals', 'Session 1 of 3')] },
  8: { sessions: [cs('Maths', 'Ch 3: Pair of Linear Equations in Two Variables', 'Session 3 of 4'), cs('Science', 'Ch 3: Metals and Non-metals', 'Session 2 of 3')] },
  9: { sessions: [cs('Maths', 'Ch 3: Pair of Linear Equations in Two Variables', 'Session 4 of 4'), cs('Science', 'Ch 3: Metals and Non-metals', 'Session 3 of 3')] },
  10: { sessions: [cs('Maths', 'Ch 4: Quadratic Equations', 'Session 1 of 4'), cs('Maths', 'Ch 4: Quadratic Equations', 'Session 2 of 4'), cs('Science', 'Ch 4: Carbon and its Compounds', 'Session 1 of 4')] },
  12: { sessions: [cs('Maths', 'Ch 4: Quadratic Equations', 'Session 3 of 4'), cs('Science', 'Ch 4: Carbon and its Compounds', 'Session 2 of 4')] },
  13: { mock: 'Maths 3, 4 | Science 3, 4' },
  14: { sessions: [cs('Maths', 'Ch 4: Quadratic Equations', 'Session 4 of 4'), cs('Science', 'Ch 4: Carbon and its Compounds', 'Session 3 of 4')] },
  15: { sessions: [cs('Maths', 'Ch 5: Arithmetic Progressions', 'Session 1 of 3'), cs('Science', 'Ch 4: Carbon and its Compounds', 'Session 4 of 4')] },
  16: { sessions: [cs('Maths', 'Ch 5: Arithmetic Progressions', 'Session 2 of 3'), cs('Maths', 'Ch 5: Arithmetic Progressions', 'Session 3 of 3'), cs('Science', 'Ch 5: Life Processes', 'Session 1 of 4')] },
  17: { sessions: [cs('Maths', 'Ch 6: Triangles', 'Session 1 of 4'), cs('Science', 'Ch 5: Life Processes', 'Session 2 of 4'), cs('Science', 'Ch 5: Life Processes', 'Session 3 of 4')] },
  18: { sessions: [cs('Maths', 'Ch 6: Triangles', 'Session 2 of 4'), cs('Science', 'Ch 5: Life Processes', 'Session 4 of 4')] },
  19: { sessions: [cs('Maths', 'Ch 6: Triangles', 'Session 3 of 4'), cs('Science', 'Ch 6: Control and Coordination', 'Session 1 of 3')] },
  20: { mock: 'Maths 4, 5, 6 | Science 4, 5, 6' },
  21: { sessions: [cs('Maths', 'Ch 6: Triangles', 'Session 4 of 4'), cs('Maths', 'Ch 7: Coordinate Geometry', 'Session 1 of 3'), cs('Science', 'Ch 6: Control and Coordination', 'Session 2 of 3')] },
  22: { sessions: [cs('Maths', 'Ch 7: Coordinate Geometry', 'Session 2 of 3'), cs('Science', 'Ch 6: Control and Coordination', 'Session 3 of 3')] },
  23: { sessions: [cs('Maths', 'Ch 7: Coordinate Geometry', 'Session 3 of 3'), cs('Science', 'Ch 7: How do Organisms Reproduce?', 'Session 1 of 2')] },
  24: { sessions: [cs('Maths', 'Ch 8: Introduction to Trigonometry', 'Session 1 of 3'), cs('Maths', 'Ch 8: Introduction to Trigonometry', 'Session 2 of 3'), cs('Science', 'Ch 7: How do Organisms Reproduce?', 'Session 2 of 2')] },
  25: { sessions: [cs('Maths', 'Ch 8: Introduction to Trigonometry', 'Session 3 of 3'), cs('Science', 'Ch 8: Heredity', 'Session 1 of 3')] },
  26: { sessions: [cs('Maths', 'Ch 9: Some Applications of Trigonometry', 'Session 1 of 3'), cs('Science', 'Ch 8: Heredity', 'Session 2 of 3')] },
  27: { mock: 'Maths 6, 7, 8, 9 | Science 6, 7, 8' },
  28: { sessions: [cs('Maths', 'Ch 9: Some Applications of Trigonometry', 'Session 2 of 3'), cs('Science', 'Ch 8: Heredity', 'Session 3 of 3'), cs('Science', 'Ch 9: Light – Reflection and Refraction', 'Session 1 of 4')] },
  29: { sessions: [cs('Maths', 'Ch 9: Some Applications of Trigonometry', 'Session 3 of 3'), cs('Maths', 'Ch 10: Circles', 'Session 1 of 3'), cs('Science', 'Ch 9: Light – Reflection and Refraction', 'Session 2 of 4')] },
  30: { sessions: [cs('Maths', 'Ch 10: Circles', 'Session 2 of 3'), cs('Science', 'Ch 9: Light – Reflection and Refraction', 'Session 3 of 4')] },
  32: { sessions: [cs('Maths', 'Ch 10: Circles', 'Session 3 of 3'), cs('Science', 'Ch 9: Light – Reflection and Refraction', 'Session 4 of 4')] },
  33: { sessions: [cs('Maths', 'Ch 11: Areas Related to Circles', 'Session 1 of 3'), cs('Maths', 'Ch 11: Areas Related to Circles', 'Session 2 of 3'), cs('Science', 'Ch 10: The Human Eye and the Colourful World', 'Session 1 of 2')] },
  34: { mock: 'Maths 9, 10, 11 | Science 8, 9, 10' },
  35: { sessions: [cs('Maths', 'Ch 11: Areas Related to Circles', 'Session 3 of 3'), cs('Science', 'Ch 10: The Human Eye and the Colourful World', 'Session 2 of 2')] },
  36: { sessions: [cs('Maths', 'Ch 12: Surface Areas and Volumes', 'Session 1 of 3'), cs('Science', 'Ch 11: Electricity', 'Session 1 of 4')] },
  37: { sessions: [cs('Maths', 'Ch 12: Surface Areas and Volumes', 'Session 2 of 3'), cs('Science', 'Ch 11: Electricity', 'Session 2 of 4')] },
  38: { sessions: [cs('Maths', 'Ch 12: Surface Areas and Volumes', 'Session 3 of 3'), cs('Maths', 'Ch 13: Statistics', 'Session 1 of 4'), cs('Science', 'Ch 11: Electricity', 'Session 3 of 4')] },
  39: { sessions: [cs('Maths', 'Ch 13: Statistics', 'Session 2 of 4'), cs('Science', 'Ch 11: Electricity', 'Session 4 of 4'), cs('Science', 'Ch 12: Magnetic Effects of Electric Current', 'Session 1 of 3')] },
  40: { sessions: [cs('Maths', 'Ch 13: Statistics', 'Session 3 of 4'), cs('Science', 'Ch 12: Magnetic Effects of Electric Current', 'Session 2 of 3')] },
  41: { mock: 'Maths 11, 12, 13 | Science 10, 11, 12' },
  42: { sessions: [cs('Maths', 'Ch 13: Statistics', 'Session 4 of 4'), cs('Science', 'Ch 12: Magnetic Effects of Electric Current', 'Session 3 of 3')] },
  44: { sessions: [cs('Maths', 'Ch 14: Probability', 'Session 1 of 3'), cs('Maths', 'Ch 14: Probability', 'Session 2 of 3'), cs('Science', 'Ch 13: Our Environment', 'Session 1 of 2')] },
  45: { sessions: [cs('Maths', 'Ch 14: Probability', 'Session 3 of 3'), cs('Science', 'Ch 13: Our Environment', 'Session 2 of 2')] },
}

function applyDailyMap(dailyMap: Record<number, { mock?: string; sessions?: CrashCourseSessionSpec[] }>): CrashCourseDaySpec[] {
  return CLASS_9_CRASH_COURSE_DAYS.map((base) => {
    if (base.type === 'holiday') return base
    const origDay = NEW_DAY_TO_ORIG_DAY.get(base.dayNumber) ?? base.dayNumber
    const override = dailyMap[origDay]
    if (!override) return base
    if (base.type === 'mock' || base.type === 'sunday_practice') {
      return { ...base, mockScope: override.mock || base.mockScope }
    }
    return { ...base, sessions: override.sessions || base.sessions }
  })
}

export const CLASS_10_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = applyDailyMap(CLASS_10_DAILY_MAP)

/**
 * Class 11 45-Day Crash Course Schedule (from CBSE_Class_11_Crash_Course_Schedule.pdf)
 */
const CLASS_11_DAILY_MAP: Record<number, { mock?: string; sessions?: CrashCourseSessionSpec[] }> = {
  1: { sessions: [cs('Maths', 'Ch 1: Sets', 'Session 1 of 2'), cs('Physics', 'Ch 1: Units and Measurements', 'Session 1 of 2'), cs('Chemistry', 'Ch 1: Some Basic Concepts of Chemistry', 'Session 1 of 3'), cs('Biology', 'Ch 1: The Living World', 'Session 1 of 2')] },
  2: { sessions: [cs('Maths', 'Ch 1: Sets', 'Session 2 of 2'), cs('Physics', 'Ch 1: Units and Measurements', 'Session 2 of 2'), cs('Chemistry', 'Ch 1: Some Basic Concepts of Chemistry', 'Session 2 of 3'), cs('Biology', 'Ch 1: The Living World', 'Session 2 of 2')] },
  3: { sessions: [cs('Maths', 'Ch 2: Relations and Functions', 'Session 1 of 3'), cs('Physics', 'Ch 2: Motion in a Straight Line', 'Session 1 of 3'), cs('Biology', 'Ch 2: Biological Classification', 'Session 1 of 2'), cs('Biology', 'Ch 2: Biological Classification', 'Session 2 of 2')] },
  4: { sessions: [cs('Maths', 'Ch 2: Relations and Functions', 'Session 2 of 3'), cs('Physics', 'Ch 2: Motion in a Straight Line', 'Session 2 of 3'), cs('Chemistry', 'Ch 1: Some Basic Concepts of Chemistry', 'Session 3 of 3'), cs('Biology', 'Ch 3: Plant Kingdom', 'Session 1 of 2')] },
  5: { sessions: [cs('Maths', 'Ch 2: Relations and Functions', 'Session 3 of 3'), cs('Physics', 'Ch 2: Motion in a Straight Line', 'Session 3 of 3'), cs('Chemistry', 'Ch 2: Structure of Atom', 'Session 1 of 3'), cs('Biology', 'Ch 3: Plant Kingdom', 'Session 2 of 2')] },
  6: { mock: 'Maths 1, 2 | Physics 1, 2 | Chemistry 1, 2 | Biology 1, 2, 3' },
  7: { sessions: [cs('Maths', 'Ch 3: Trigonometric Functions', 'Session 1 of 3'), cs('Physics', 'Ch 3: Motion in a Plane', 'Session 1 of 3'), cs('Chemistry', 'Ch 2: Structure of Atom', 'Session 2 of 3'), cs('Biology', 'Ch 4: Animal Kingdom', 'Session 1 of 2')] },
  8: { sessions: [cs('Maths', 'Ch 3: Trigonometric Functions', 'Session 2 of 3'), cs('Physics', 'Ch 3: Motion in a Plane', 'Session 2 of 3'), cs('Chemistry', 'Ch 2: Structure of Atom', 'Session 3 of 3'), cs('Biology', 'Ch 4: Animal Kingdom', 'Session 2 of 2')] },
  9: { sessions: [cs('Maths', 'Ch 3: Trigonometric Functions', 'Session 3 of 3'), cs('Maths', 'Ch 4: Complex Numbers and Quadratic Equations', 'Session 1 of 3'), cs('Physics', 'Ch 3: Motion in a Plane', 'Session 3 of 3'), cs('Biology', 'Ch 5: Morphology of Flowering Plants', 'Session 1 of 2')] },
  10: { sessions: [cs('Maths', 'Ch 4: Complex Numbers and Quadratic Equations', 'Session 2 of 3'), cs('Physics', 'Ch 4: Laws of Motion', 'Session 1 of 3'), cs('Chemistry', 'Ch 3: Classification of Elements and Periodicity in Properties', 'Session 1 of 3'), cs('Biology', 'Ch 5: Morphology of Flowering Plants', 'Session 2 of 2')] },
  12: { sessions: [cs('Maths', 'Ch 4: Complex Numbers and Quadratic Equations', 'Session 3 of 3'), cs('Physics', 'Ch 4: Laws of Motion', 'Session 2 of 3'), cs('Chemistry', 'Ch 3: Classification of Elements and Periodicity in Properties', 'Session 2 of 3'), cs('Biology', 'Ch 6: Anatomy of Flowering Plants', 'Session 1 of 2')] },
  13: { mock: 'Maths 3, 4 | Physics 3, 4 | Chemistry 2, 3 | Biology 4, 5, 6' },
  14: { sessions: [cs('Maths', 'Ch 5: Linear Inequalities', 'Session 1 of 2'), cs('Physics', 'Ch 4: Laws of Motion', 'Session 3 of 3'), cs('Physics', 'Ch 5: Work, Energy and Power', 'Session 1 of 3'), cs('Biology', 'Ch 6: Anatomy of Flowering Plants', 'Session 2 of 2')] },
  15: { sessions: [cs('Maths', 'Ch 5: Linear Inequalities', 'Session 2 of 2'), cs('Physics', 'Ch 5: Work, Energy and Power', 'Session 2 of 3'), cs('Chemistry', 'Ch 3: Classification of Elements and Periodicity in Properties', 'Session 3 of 3'), cs('Biology', 'Ch 7: Structural Organisation in Animals', 'Session 1 of 2')] },
  16: { sessions: [cs('Maths', 'Ch 6: Permutations and Combinations', 'Session 1 of 3'), cs('Physics', 'Ch 5: Work, Energy and Power', 'Session 3 of 3'), cs('Chemistry', 'Ch 4: Chemical Bonding and Molecular Structure', 'Session 1 of 4'), cs('Biology', 'Ch 7: Structural Organisation in Animals', 'Session 2 of 2')] },
  17: { sessions: [cs('Maths', 'Ch 6: Permutations and Combinations', 'Session 2 of 3'), cs('Physics', 'Ch 6: System of Particles and Rotational Motion', 'Session 1 of 4'), cs('Chemistry', 'Ch 4: Chemical Bonding and Molecular Structure', 'Session 2 of 4'), cs('Biology', 'Ch 8: Cell: The Unit of Life', 'Session 1 of 3')] },
  18: { sessions: [cs('Maths', 'Ch 6: Permutations and Combinations', 'Session 3 of 3'), cs('Physics', 'Ch 6: System of Particles and Rotational Motion', 'Session 2 of 4'), cs('Chemistry', 'Ch 4: Chemical Bonding and Molecular Structure', 'Session 3 of 4'), cs('Biology', 'Ch 8: Cell: The Unit of Life', 'Session 2 of 3')] },
  19: { sessions: [cs('Maths', 'Ch 7: Binomial Theorem', 'Session 1 of 2'), cs('Physics', 'Ch 6: System of Particles and Rotational Motion', 'Session 3 of 4'), cs('Biology', 'Ch 8: Cell: The Unit of Life', 'Session 3 of 3'), cs('Biology', 'Ch 9: Biomolecules', 'Session 1 of 3')] },
  20: { mock: 'Maths 5, 6, 7 | Physics 4, 5, 6 | Chemistry 3, 4 | Biology 6, 7, 8, 9' },
  21: { sessions: [cs('Maths', 'Ch 7: Binomial Theorem', 'Session 2 of 2'), cs('Physics', 'Ch 6: System of Particles and Rotational Motion', 'Session 4 of 4'), cs('Chemistry', 'Ch 4: Chemical Bonding and Molecular Structure', 'Session 4 of 4'), cs('Biology', 'Ch 9: Biomolecules', 'Session 2 of 3')] },
  22: { sessions: [cs('Maths', 'Ch 8: Sequences and Series', 'Session 1 of 3'), cs('Physics', 'Ch 7: Gravitation', 'Session 1 of 3'), cs('Chemistry', 'Ch 5: Chemical Thermodynamics', 'Session 1 of 3'), cs('Biology', 'Ch 9: Biomolecules', 'Session 3 of 3')] },
  23: { sessions: [cs('Maths', 'Ch 8: Sequences and Series', 'Session 2 of 3'), cs('Physics', 'Ch 7: Gravitation', 'Session 2 of 3'), cs('Chemistry', 'Ch 5: Chemical Thermodynamics', 'Session 2 of 3'), cs('Biology', 'Ch 10: Cell Cycle and Cell Division', 'Session 1 of 2')] },
  24: { sessions: [cs('Maths', 'Ch 8: Sequences and Series', 'Session 3 of 3'), cs('Physics', 'Ch 7: Gravitation', 'Session 3 of 3'), cs('Chemistry', 'Ch 5: Chemical Thermodynamics', 'Session 3 of 3'), cs('Biology', 'Ch 10: Cell Cycle and Cell Division', 'Session 2 of 2')] },
  25: { sessions: [cs('Maths', 'Ch 9: Straight Lines', 'Session 1 of 3'), cs('Physics', 'Ch 8: Mechanical Properties of Solids', 'Session 1 of 2'), cs('Biology', 'Ch 11: Photosynthesis in Higher Plants', 'Session 1 of 2'), cs('Biology', 'Ch 11: Photosynthesis in Higher Plants', 'Session 2 of 2')] },
  26: { sessions: [cs('Maths', 'Ch 9: Straight Lines', 'Session 2 of 3'), cs('Physics', 'Ch 8: Mechanical Properties of Solids', 'Session 2 of 2'), cs('Chemistry', 'Ch 6: Equilibrium', 'Session 1 of 4'), cs('Biology', 'Ch 12: Respiration in Plants', 'Session 1 of 2')] },
  27: { mock: 'Maths 7, 8, 9 | Physics 6, 7, 8 | Chemistry 4, 5, 6 | Biology 9, 10, 11, 12' },
  28: { sessions: [cs('Maths', 'Ch 9: Straight Lines', 'Session 3 of 3'), cs('Physics', 'Ch 9: Mechanical Properties of Fluids', 'Session 1 of 3'), cs('Chemistry', 'Ch 6: Equilibrium', 'Session 2 of 4'), cs('Biology', 'Ch 12: Respiration in Plants', 'Session 2 of 2')] },
  29: { sessions: [cs('Maths', 'Ch 10: Conic Sections', 'Session 1 of 3'), cs('Physics', 'Ch 9: Mechanical Properties of Fluids', 'Session 2 of 3'), cs('Chemistry', 'Ch 6: Equilibrium', 'Session 3 of 4'), cs('Biology', 'Ch 13: Plant Growth and Development', 'Session 1 of 2')] },
  30: { sessions: [cs('Maths', 'Ch 10: Conic Sections', 'Session 2 of 3'), cs('Physics', 'Ch 9: Mechanical Properties of Fluids', 'Session 3 of 3'), cs('Chemistry', 'Ch 6: Equilibrium', 'Session 4 of 4'), cs('Biology', 'Ch 13: Plant Growth and Development', 'Session 2 of 2')] },
  32: { sessions: [cs('Maths', 'Ch 10: Conic Sections', 'Session 3 of 3'), cs('Maths', 'Ch 11: Introduction to Three Dimensional Geometry', 'Session 1 of 2'), cs('Physics', 'Ch 10: Thermal Properties of Matter', 'Session 1 of 2'), cs('Biology', 'Ch 14: Breathing and Exchange of Gases', 'Session 1 of 2')] },
  33: { sessions: [cs('Maths', 'Ch 11: Introduction to Three Dimensional Geometry', 'Session 2 of 2'), cs('Physics', 'Ch 10: Thermal Properties of Matter', 'Session 2 of 2'), cs('Chemistry', 'Ch 7: Redox Reactions', 'Session 1 of 2'), cs('Biology', 'Ch 14: Breathing and Exchange of Gases', 'Session 2 of 2')] },
  34: { mock: 'Maths 9, 10, 11 | Physics 9, 10 | Chemistry 6, 7 | Biology 12, 13, 14' },
  35: { sessions: [cs('Maths', 'Ch 12: Limits and Derivatives', 'Session 1 of 4'), cs('Physics', 'Ch 11: Thermodynamics', 'Session 1 of 3'), cs('Chemistry', 'Ch 7: Redox Reactions', 'Session 2 of 2'), cs('Biology', 'Ch 15: Body Fluids and Circulation', 'Session 1 of 2')] },
  36: { sessions: [cs('Maths', 'Ch 12: Limits and Derivatives', 'Session 2 of 4'), cs('Physics', 'Ch 11: Thermodynamics', 'Session 2 of 3'), cs('Physics', 'Ch 11: Thermodynamics', 'Session 3 of 3'), cs('Biology', 'Ch 15: Body Fluids and Circulation', 'Session 2 of 2')] },
  37: { sessions: [cs('Maths', 'Ch 12: Limits and Derivatives', 'Session 3 of 4'), cs('Physics', 'Ch 12: Kinetic Theory', 'Session 1 of 2'), cs('Chemistry', 'Ch 8: Organic Chemistry: Some Basic Principles and Techniques', 'Session 1 of 3'), cs('Biology', 'Ch 16: Excretory Products and their Elimination', 'Session 1 of 2')] },
  38: { sessions: [cs('Maths', 'Ch 12: Limits and Derivatives', 'Session 4 of 4'), cs('Physics', 'Ch 12: Kinetic Theory', 'Session 2 of 2'), cs('Chemistry', 'Ch 8: Organic Chemistry: Some Basic Principles and Techniques', 'Session 2 of 3'), cs('Biology', 'Ch 16: Excretory Products and their Elimination', 'Session 2 of 2')] },
  39: { sessions: [cs('Maths', 'Ch 13: Statistics', 'Session 1 of 2'), cs('Physics', 'Ch 13: Oscillations', 'Session 1 of 3'), cs('Chemistry', 'Ch 8: Organic Chemistry: Some Basic Principles and Techniques', 'Session 3 of 3'), cs('Biology', 'Ch 17: Locomotion and Movement', 'Session 1 of 2')] },
  40: { sessions: [cs('Maths', 'Ch 13: Statistics', 'Session 2 of 2'), cs('Physics', 'Ch 13: Oscillations', 'Session 2 of 3'), cs('Chemistry', 'Ch 9: Hydrocarbons', 'Session 1 of 3'), cs('Biology', 'Ch 17: Locomotion and Movement', 'Session 2 of 2')] },
  41: { mock: 'Maths 12, 13 | Physics 11, 12, 13 | Chemistry 7, 8, 9 | Biology 15, 16, 17' },
  42: { sessions: [cs('Maths', 'Ch 14: Probability', 'Session 1 of 3'), cs('Physics', 'Ch 13: Oscillations', 'Session 3 of 3'), cs('Biology', 'Ch 18: Neural Control and Coordination', 'Session 1 of 2'), cs('Biology', 'Ch 18: Neural Control and Coordination', 'Session 2 of 2')] },
  44: { sessions: [cs('Maths', 'Ch 14: Probability', 'Session 2 of 3'), cs('Physics', 'Ch 14: Waves', 'Session 1 of 2'), cs('Chemistry', 'Ch 9: Hydrocarbons', 'Session 2 of 3'), cs('Biology', 'Ch 19: Chemical Coordination and Integration', 'Session 1 of 2')] },
  45: { sessions: [cs('Maths', 'Ch 14: Probability', 'Session 3 of 3'), cs('Physics', 'Ch 14: Waves', 'Session 2 of 2'), cs('Chemistry', 'Ch 9: Hydrocarbons', 'Session 3 of 3'), cs('Biology', 'Ch 19: Chemical Coordination and Integration', 'Session 2 of 2')] },
}

/**
 * Class 12 45-Day Crash Course Schedule (from CBSE_Class_12_Crash_Course_Schedule.pdf)
 */
const CLASS_12_DAILY_MAP: Record<number, { mock?: string; sessions?: CrashCourseSessionSpec[] }> = {
  1: { sessions: [cs('Maths', 'Ch 1: Relations and Functions', 'Session 1 of 3'), cs('Physics', 'Ch 1: Electric Charges and Fields', 'Session 1 of 4'), cs('Chemistry', 'Ch 1: Solutions', 'Session 1 of 3'), cs('Biology', 'Ch 1: Sexual Reproduction in Flowering Plants', 'Session 1 of 2')] },
  2: { sessions: [cs('Maths', 'Ch 1: Relations and Functions', 'Session 2 of 3'), cs('Physics', 'Ch 1: Electric Charges and Fields', 'Session 2 of 4'), cs('Chemistry', 'Ch 1: Solutions', 'Session 2 of 3'), cs('Biology', 'Ch 1: Sexual Reproduction in Flowering Plants', 'Session 2 of 2')] },
  3: { sessions: [cs('Maths', 'Ch 1: Relations and Functions', 'Session 3 of 3'), cs('Maths', 'Ch 2: Inverse Trigonometric Functions', 'Session 1 of 3'), cs('Physics', 'Ch 1: Electric Charges and Fields', 'Session 3 of 4'), cs('Physics', 'Ch 1: Electric Charges and Fields', 'Session 4 of 4')] },
  4: { sessions: [cs('Maths', 'Ch 2: Inverse Trigonometric Functions', 'Session 2 of 3'), cs('Physics', 'Ch 2: Electrostatic Potential and Capacitance', 'Session 1 of 4'), cs('Chemistry', 'Ch 1: Solutions', 'Session 3 of 3'), cs('Biology', 'Ch 2: Human Reproduction', 'Session 1 of 2')] },
  5: { sessions: [cs('Maths', 'Ch 2: Inverse Trigonometric Functions', 'Session 3 of 3'), cs('Physics', 'Ch 2: Electrostatic Potential and Capacitance', 'Session 2 of 4'), cs('Chemistry', 'Ch 2: Electrochemistry', 'Session 1 of 3'), cs('Biology', 'Ch 2: Human Reproduction', 'Session 2 of 2')] },
  6: { mock: 'Maths 1, 2 | Physics 1, 2 | Chemistry 1, 2 | Biology 1, 2' },
  7: { sessions: [cs('Maths', 'Ch 3: Matrices', 'Session 1 of 3'), cs('Physics', 'Ch 2: Electrostatic Potential and Capacitance', 'Session 3 of 4'), cs('Chemistry', 'Ch 2: Electrochemistry', 'Session 2 of 3'), cs('Biology', 'Ch 3: Reproductive Health', 'Session 1 of 2')] },
  8: { sessions: [cs('Maths', 'Ch 3: Matrices', 'Session 2 of 3'), cs('Physics', 'Ch 2: Electrostatic Potential and Capacitance', 'Session 4 of 4'), cs('Physics', 'Ch 3: Current Electricity', 'Session 1 of 4'), cs('Chemistry', 'Ch 2: Electrochemistry', 'Session 3 of 3')] },
  9: { sessions: [cs('Maths', 'Ch 3: Matrices', 'Session 3 of 3'), cs('Physics', 'Ch 3: Current Electricity', 'Session 2 of 4'), cs('Chemistry', 'Ch 3: Chemical Kinetics', 'Session 1 of 3'), cs('Biology', 'Ch 3: Reproductive Health', 'Session 2 of 2')] },
  10: { sessions: [cs('Maths', 'Ch 4: Determinants', 'Session 1 of 3'), cs('Maths', 'Ch 4: Determinants', 'Session 2 of 3'), cs('Physics', 'Ch 3: Current Electricity', 'Session 3 of 4'), cs('Biology', 'Ch 4: Principles of Inheritance and Variation', 'Session 1 of 3')] },
  12: { sessions: [cs('Maths', 'Ch 4: Determinants', 'Session 3 of 3'), cs('Physics', 'Ch 3: Current Electricity', 'Session 4 of 4'), cs('Chemistry', 'Ch 3: Chemical Kinetics', 'Session 2 of 3'), cs('Biology', 'Ch 4: Principles of Inheritance and Variation', 'Session 2 of 3')] },
  13: { mock: 'Maths 3, 4 | Physics 2, 3 | Chemistry 2, 3 | Biology 3, 4' },
  14: { sessions: [cs('Maths', 'Ch 5: Continuity and Differentiability', 'Session 1 of 4'), cs('Physics', 'Ch 4: Moving Charges and Magnetism', 'Session 1 of 4'), cs('Chemistry', 'Ch 3: Chemical Kinetics', 'Session 3 of 3'), cs('Biology', 'Ch 4: Principles of Inheritance and Variation', 'Session 3 of 3')] },
  15: { sessions: [cs('Maths', 'Ch 5: Continuity and Differentiability', 'Session 2 of 4'), cs('Physics', 'Ch 4: Moving Charges and Magnetism', 'Session 2 of 4'), cs('Physics', 'Ch 4: Moving Charges and Magnetism', 'Session 3 of 4'), cs('Chemistry', 'Ch 4: The d- and f-Block Elements', 'Session 1 of 3')] },
  16: { sessions: [cs('Maths', 'Ch 5: Continuity and Differentiability', 'Session 3 of 4'), cs('Physics', 'Ch 4: Moving Charges and Magnetism', 'Session 4 of 4'), cs('Chemistry', 'Ch 4: The d- and f-Block Elements', 'Session 2 of 3'), cs('Biology', 'Ch 5: Molecular Basis of Inheritance', 'Session 1 of 3')] },
  17: { sessions: [cs('Maths', 'Ch 5: Continuity and Differentiability', 'Session 4 of 4'), cs('Physics', 'Ch 5: Magnetism and Matter', 'Session 1 of 2'), cs('Chemistry', 'Ch 4: The d- and f-Block Elements', 'Session 3 of 3'), cs('Biology', 'Ch 5: Molecular Basis of Inheritance', 'Session 2 of 3')] },
  18: { sessions: [cs('Maths', 'Ch 6: Applications of Derivatives', 'Session 1 of 4'), cs('Maths', 'Ch 6: Applications of Derivatives', 'Session 2 of 4'), cs('Physics', 'Ch 5: Magnetism and Matter', 'Session 2 of 2'), cs('Biology', 'Ch 5: Molecular Basis of Inheritance', 'Session 3 of 3')] },
  19: { sessions: [cs('Maths', 'Ch 6: Applications of Derivatives', 'Session 3 of 4'), cs('Physics', 'Ch 6: Electromagnetic Induction', 'Session 1 of 3'), cs('Physics', 'Ch 6: Electromagnetic Induction', 'Session 2 of 3'), cs('Chemistry', 'Ch 5: Coordination Compounds', 'Session 1 of 3')] },
  20: { mock: 'Maths 5, 6 | Physics 4, 5, 6 | Chemistry 3, 4, 5 | Biology 4, 5' },
  21: { sessions: [cs('Maths', 'Ch 6: Applications of Derivatives', 'Session 4 of 4'), cs('Physics', 'Ch 6: Electromagnetic Induction', 'Session 3 of 3'), cs('Chemistry', 'Ch 5: Coordination Compounds', 'Session 2 of 3'), cs('Biology', 'Ch 6: Evolution', 'Session 1 of 2')] },
  22: { sessions: [cs('Maths', 'Ch 7: Integrals', 'Session 1 of 4'), cs('Physics', 'Ch 7: Alternating Current', 'Session 1 of 3'), cs('Chemistry', 'Ch 5: Coordination Compounds', 'Session 3 of 3'), cs('Biology', 'Ch 6: Evolution', 'Session 2 of 2')] },
  23: { sessions: [cs('Maths', 'Ch 7: Integrals', 'Session 2 of 4'), cs('Physics', 'Ch 7: Alternating Current', 'Session 2 of 3'), cs('Chemistry', 'Ch 6: Haloalkanes and Haloarenes', 'Session 1 of 3'), cs('Biology', 'Ch 7: Human Health and Disease', 'Session 1 of 2')] },
  24: { sessions: [cs('Maths', 'Ch 7: Integrals', 'Session 3 of 4'), cs('Physics', 'Ch 7: Alternating Current', 'Session 3 of 3'), cs('Chemistry', 'Ch 6: Haloalkanes and Haloarenes', 'Session 2 of 3'), cs('Biology', 'Ch 7: Human Health and Disease', 'Session 2 of 2')] },
  25: { sessions: [cs('Maths', 'Ch 7: Integrals', 'Session 4 of 4'), cs('Maths', 'Ch 8: Applications of Integrals', 'Session 1 of 3'), cs('Physics', 'Ch 8: Electromagnetic Waves', 'Session 1 of 2'), cs('Physics', 'Ch 8: Electromagnetic Waves', 'Session 2 of 2')] },
  26: { sessions: [cs('Maths', 'Ch 8: Applications of Integrals', 'Session 2 of 3'), cs('Physics', 'Ch 9: Ray Optics and Optical Instruments', 'Session 1 of 4'), cs('Chemistry', 'Ch 6: Haloalkanes and Haloarenes', 'Session 3 of 3'), cs('Biology', 'Ch 8: Microbes in Human Welfare', 'Session 1 of 2')] },
  27: { mock: 'Maths 6, 7, 8 | Physics 6, 7, 8, 9 | Chemistry 5, 6 | Biology 6, 7, 8' },
  28: { sessions: [cs('Maths', 'Ch 8: Applications of Integrals', 'Session 3 of 3'), cs('Physics', 'Ch 9: Ray Optics and Optical Instruments', 'Session 2 of 4'), cs('Chemistry', 'Ch 7: Alcohols, Phenols and Ethers', 'Session 1 of 3'), cs('Biology', 'Ch 8: Microbes in Human Welfare', 'Session 2 of 2')] },
  29: { sessions: [cs('Maths', 'Ch 9: Differential Equations', 'Session 1 of 3'), cs('Physics', 'Ch 9: Ray Optics and Optical Instruments', 'Session 3 of 4'), cs('Chemistry', 'Ch 7: Alcohols, Phenols and Ethers', 'Session 2 of 3'), cs('Biology', 'Ch 9: Biotechnology: Principles and Processes', 'Session 1 of 2')] },
  30: { sessions: [cs('Maths', 'Ch 9: Differential Equations', 'Session 2 of 3'), cs('Physics', 'Ch 9: Ray Optics and Optical Instruments', 'Session 4 of 4'), cs('Physics', 'Ch 10: Wave Optics', 'Session 1 of 3'), cs('Chemistry', 'Ch 7: Alcohols, Phenols and Ethers', 'Session 3 of 3')] },
  32: { sessions: [cs('Maths', 'Ch 9: Differential Equations', 'Session 3 of 3'), cs('Physics', 'Ch 10: Wave Optics', 'Session 2 of 3'), cs('Chemistry', 'Ch 8: Aldehydes, Ketones and Carboxylic Acids', 'Session 1 of 3'), cs('Biology', 'Ch 9: Biotechnology: Principles and Processes', 'Session 2 of 2')] },
  33: { sessions: [cs('Maths', 'Ch 10: Vector Algebra', 'Session 1 of 3'), cs('Maths', 'Ch 10: Vector Algebra', 'Session 2 of 3'), cs('Physics', 'Ch 10: Wave Optics', 'Session 3 of 3'), cs('Biology', 'Ch 10: Biotechnology and its Applications', 'Session 1 of 2')] },
  34: { mock: 'Maths 8, 9, 10 | Physics 9, 10 | Chemistry 7, 8 | Biology 8, 9, 10' },
  35: { sessions: [cs('Maths', 'Ch 10: Vector Algebra', 'Session 3 of 3'), cs('Physics', 'Ch 11: Dual Nature of Radiation and Matter', 'Session 1 of 3'), cs('Chemistry', 'Ch 8: Aldehydes, Ketones and Carboxylic Acids', 'Session 2 of 3'), cs('Biology', 'Ch 10: Biotechnology and its Applications', 'Session 2 of 2')] },
  36: { sessions: [cs('Maths', 'Ch 11: Three Dimensional Geometry', 'Session 1 of 3'), cs('Physics', 'Ch 11: Dual Nature of Radiation and Matter', 'Session 2 of 3'), cs('Chemistry', 'Ch 8: Aldehydes, Ketones and Carboxylic Acids', 'Session 3 of 3'), cs('Biology', 'Ch 11: Organisms and Populations', 'Session 1 of 2')] },
  37: { sessions: [cs('Maths', 'Ch 11: Three Dimensional Geometry', 'Session 2 of 3'), cs('Physics', 'Ch 11: Dual Nature of Radiation and Matter', 'Session 3 of 3'), cs('Physics', 'Ch 12: Atoms', 'Session 1 of 2'), cs('Chemistry', 'Ch 9: Amines', 'Session 1 of 3')] },
  38: { sessions: [cs('Maths', 'Ch 11: Three Dimensional Geometry', 'Session 3 of 3'), cs('Physics', 'Ch 12: Atoms', 'Session 2 of 2'), cs('Chemistry', 'Ch 9: Amines', 'Session 2 of 3'), cs('Biology', 'Ch 11: Organisms and Populations', 'Session 2 of 2')] },
  39: { sessions: [cs('Maths', 'Ch 12: Linear Programming', 'Session 1 of 3'), cs('Physics', 'Ch 13: Nuclei', 'Session 1 of 3'), cs('Chemistry', 'Ch 9: Amines', 'Session 3 of 3'), cs('Biology', 'Ch 12: Ecosystem', 'Session 1 of 2')] },
  40: { sessions: [cs('Maths', 'Ch 12: Linear Programming', 'Session 2 of 3'), cs('Maths', 'Ch 12: Linear Programming', 'Session 3 of 3'), cs('Physics', 'Ch 13: Nuclei', 'Session 2 of 3'), cs('Biology', 'Ch 12: Ecosystem', 'Session 2 of 2')] },
  41: { mock: 'Maths 10, 11, 12 | Physics 11, 12, 13 | Chemistry 8, 9 | Biology 10, 11, 12' },
  42: { sessions: [cs('Maths', 'Ch 13: Probability', 'Session 1 of 3'), cs('Physics', 'Ch 13: Nuclei', 'Session 3 of 3'), cs('Physics', 'Ch 14: Semiconductor Electronics: Materials, Devices and Simple Circuits', 'Session 1 of 3'), cs('Chemistry', 'Ch 10: Biomolecules', 'Session 1 of 3')] },
  44: { sessions: [cs('Maths', 'Ch 13: Probability', 'Session 2 of 3'), cs('Physics', 'Ch 14: Semiconductor Electronics: Materials, Devices and Simple Circuits', 'Session 2 of 3'), cs('Chemistry', 'Ch 10: Biomolecules', 'Session 2 of 3'), cs('Biology', 'Ch 13: Biodiversity and Conservation', 'Session 1 of 2')] },
  45: { sessions: [cs('Maths', 'Ch 13: Probability', 'Session 3 of 3'), cs('Physics', 'Ch 14: Semiconductor Electronics: Materials, Devices and Simple Circuits', 'Session 3 of 3'), cs('Chemistry', 'Ch 10: Biomolecules', 'Session 3 of 3'), cs('Biology', 'Ch 13: Biodiversity and Conservation', 'Session 2 of 2')] },
}

export const CLASS_11_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = applyDailyMap(CLASS_11_DAILY_MAP)
export const CLASS_12_CRASH_COURSE_DAYS: CrashCourseDaySpec[] = applyDailyMap(CLASS_12_DAILY_MAP)

const COMMERCE_11_TRACKS: Array<{ subject: string; chapters: string[] }> = [
  {
    subject: 'Accountancy',
    chapters: [
      'Ch 1: Introduction to Accounting',
      'Ch 2: Theory Base of Accounting',
      'Ch 3: Recording of Transactions - I',
      'Ch 4: Recording of Transactions - II',
      'Ch 5: Bank Reconciliation Statement',
      'Ch 6: Trial Balance and Rectification of Errors',
      'Ch 7: Depreciation, Provisions and Reserves',
      'Ch 8: Financial Statements - I',
      'Ch 9: Financial Statements - II',
    ],
  },
  {
    subject: 'Business Studies',
    chapters: [
      'Ch 1: Business, Trade and Commerce',
      'Ch 2: Forms of Business Organisation',
      'Ch 3: Private, Public and Global Enterprises',
      'Ch 4: Business Services',
      'Ch 5: Emerging Modes of Business',
      'Ch 6: Social Responsibilities of Business and Business Ethics',
      'Ch 7: Formation of a Company',
      'Ch 8: Sources of Business Finance',
      'Ch 9: MSME and Business Entrepreneurship',
      'Ch 10: Internal Trade',
      'Ch 11: International Business',
    ],
  },
  {
    subject: 'Economics',
    chapters: [
      'Ch 1: Introduction',
      'Ch 2: Collection of Data',
      'Ch 3: Organisation of Data',
      'Ch 4: Presentation of Data',
      'Ch 5: Measures of Central Tendency',
      'Ch 6: Correlation',
      'Ch 7: Index Numbers',
      'Ch 8: Use of Statistical Tools',
      'Ch 9: Introduction to Microeconomics',
      'Ch 10: Theory of Consumer Behaviour',
      'Ch 11: Production and Costs',
      'Ch 12: Theory of the Firm under Perfect Competition',
      'Ch 13: Market Equilibrium',
    ],
  },
]

const COMMERCE_12_TRACKS: Array<{ subject: string; chapters: string[] }> = [
  {
    subject: 'Accountancy',
    chapters: [
      'Ch 1: Accounting for Partnership: Basic Concepts',
      'Ch 2: Reconstitution of a Partnership Firm – Admission of a Partner',
      'Ch 3: Reconstitution of a Partnership Firm – Retirement/Death of a Partner',
      'Ch 4: Dissolution of Partnership Firm',
      'Ch 5: Accounting for Share Capital',
      'Ch 6: Issue and Redemption of Debentures',
      'Ch 7: Financial Statements of a Company',
      'Ch 8: Analysis of Financial Statements',
      'Ch 9: Accounting Ratios',
      'Ch 10: Cash Flow Statement',
    ],
  },
  {
    subject: 'Business Studies',
    chapters: [
      'Ch 1: Nature and Significance of Management',
      'Ch 2: Principles of Management',
      'Ch 3: Business Environment',
      'Ch 4: Planning',
      'Ch 5: Organising',
      'Ch 6: Staffing',
      'Ch 7: Directing',
      'Ch 8: Controlling',
      'Ch 9: Financial Management',
      'Ch 10: Marketing',
      'Ch 11: Consumer Protection',
    ],
  },
  {
    subject: 'Economics',
    chapters: [
      'Ch 1: Introduction to Macroeconomics',
      'Ch 2: National Income Accounting',
      'Ch 3: Money and Banking',
      'Ch 4: Determination of Income and Employment',
      'Ch 5: Government Budget and the Economy',
      'Ch 6: Open Economy Macroeconomics',
      'Ch 7: Indian Economy on the Eve of Independence',
      'Ch 8: Indian Economy 1950–1990',
      'Ch 9: Economic Reforms Since 1991',
      'Ch 10: Human Capital Formation in India',
      'Ch 11: Rural Development',
      'Ch 12: Employment: Growth, Informalisation and Other Issues',
      'Ch 13: Environment and Sustainable Development',
      'Ch 14: Comparative Development Experiences of India and Its Neighbours',
    ],
  },
]

function buildCommerceCrashDays(isClass12: boolean, includeMaths: boolean): CrashCourseDaySpec[] {
  const baseDays = isClass12 ? CLASS_12_CRASH_COURSE_DAYS : CLASS_11_CRASH_COURSE_DAYS
  const tracks = isClass12 ? COMMERCE_12_TRACKS : COMMERCE_11_TRACKS
  const teachingDayIndices = baseDays
    .map((d, i) => (d.type === 'class' ? i : -1))
    .filter((i) => i >= 0)

  const sessionsByDay = new Map<number, CrashCourseSessionSpec[]>()
  for (const idx of teachingDayIndices) sessionsByDay.set(idx, [])

  // Expand each track sequentially across available teaching days (2 sessions per chapter)
  for (const track of tracks) {
    const slotsNeeded = track.chapters.length * 2
    const stride = teachingDayIndices.length / slotsNeeded
    track.chapters.forEach((chapter, cIdx) => {
      for (let part = 1; part <= 2; part++) {
        const slot = Math.min(teachingDayIndices.length - 1, Math.floor((cIdx * 2 + (part - 1)) * stride))
        const dayIdx = teachingDayIndices[slot]
        sessionsByDay.get(dayIdx)?.push(cs(track.subject, chapter, `Session ${part} of 2`))
      }
    })
  }

  let weekNum = 0
  return baseDays.map((base, idx) => {
    if (base.type === 'holiday') return base
    if (base.type === 'mock' || base.type === 'sunday_practice') {
      weekNum += 1
      const subjectList = isClass12
        ? includeMaths
          ? ['Accountancy', 'Business Studies', 'Economics', 'Maths']
          : ['Accountancy', 'Business Studies', 'Economics']
        : includeMaths
          ? ['Accountancy', 'Business Studies', 'Economics', 'Maths']
          : ['Accountancy', 'Business Studies', 'Economics']
      return {
        ...base,
        mockScope: `${subjectList.join(' | ')} (Week ${weekNum})`,
      }
    }
    const commerceSessions = sessionsByDay.get(idx) || []
    const mathSessions = includeMaths
      ? base.sessions.filter((s) => doesSubjectMatchStream(s.subject, 'pcm', isClass12 ? 'Class 12' : 'Class 11') && s.subject.toLowerCase().includes('math'))
      : []
    const combined = [...commerceSessions, ...mathSessions]
    return {
      ...base,
      sessions: combined.length > 0 ? combined : base.sessions,
    }
  })
}

function filterScienceDaysByStream(
  days: CrashCourseDaySpec[],
  streamId: string,
  classLevel?: string | null
): CrashCourseDaySpec[] {
  return days.map((day) => {
    if (day.type === 'holiday') return day
    if (day.type === 'mock' || day.type === 'sunday_practice') {
      if (!day.mockScope) return day
      const keptParts = day.mockScope
        .split('|')
        .map((p) => p.trim())
        .filter((part) => {
          const subjectWord = part.split(/\s+/)[0]
          return doesSubjectMatchStream(subjectWord, streamId, classLevel)
        })
      return {
        ...day,
        mockScope: keptParts.length > 0 ? keptParts.join(' | ') : day.mockScope,
      }
    }
    const filtered = day.sessions.filter((s) => doesSubjectMatchStream(s.subject, streamId, classLevel))
    return {
      ...day,
      sessions: filtered.length > 0 ? filtered : day.sessions,
    }
  })
}

export function getCrashCourseDays(classLevel?: string | null, stream?: string | null): CrashCourseDaySpec[] {
  const norm = (classLevel || '').toLowerCase()
  const baseDays = norm.includes('12')
    ? CLASS_12_CRASH_COURSE_DAYS
    : norm.includes('11')
      ? CLASS_11_CRASH_COURSE_DAYS
      : norm.includes('10')
        ? CLASS_10_CRASH_COURSE_DAYS
        : CLASS_9_CRASH_COURSE_DAYS

  if (!isSeniorSecondaryClass(classLevel)) return baseDays
  const streamId = normalizeStreamId(stream)
  if (!streamId) return baseDays

  const isClass12 = norm.includes('12')
  if (streamId === 'commerce_maths') return buildCommerceCrashDays(isClass12, true)
  if (streamId === 'commerce_no_maths') return buildCommerceCrashDays(isClass12, false)
  return filterScienceDaysByStream(baseDays, streamId, classLevel)
}

export function getCrashCourseDayByDate(
  dateIso: string,
  classLevel?: string | null,
  stream?: string | null
): CrashCourseDaySpec | null {
  return getCrashCourseDays(classLevel, stream).find((d) => d.date === dateIso) || null
}

function normalizeWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['the', 'and', 'for', 'session', 'part', 'class', 'chapter'].includes(w))
}

export function matchModuleForCrashSession(
  spec: CrashCourseSessionSpec,
  candidates: ModuleCandidate[]
): string | null {
  if (!candidates.length) return null
  const subjLower = spec.subject.toLowerCase()
  const specWords = normalizeWords(spec.chapterLabel)
  const chNumMatch = spec.chapterLabel.match(/ch\s*(\d+)/i)
  const chNum = chNumMatch ? Number(chNumMatch[1]) : null

  const sessionIdxMatch = spec.sessionLabel?.match(/session\s*(\d+)/i)
  const sessionIdx = sessionIdxMatch ? Number(sessionIdxMatch[1]) : 1

  const subjectFiltered = candidates.filter((c) => {
    const s = `${c.subject || ''} ${c.title || ''}`.toLowerCase()
    if (subjLower === 'maths') return s.includes('math') || s.includes('ganit')
    if (subjLower === 'science') return s.includes('scien') || s.includes('phys') || s.includes('chem') || s.includes('bio')
    if (subjLower === 'physics') return s.includes('phys') || s.includes('scien')
    if (subjLower === 'chemistry') return s.includes('chem') || s.includes('scien')
    if (subjLower === 'biology') return s.includes('bio') || s.includes('scien')
    return s.includes(subjLower)
  })

  const pool = subjectFiltered.length > 0 ? subjectFiltered : candidates

  // Score candidates by token overlap + chapter number match
  let bestScore = -1
  let matchingGroup: ModuleCandidate[] = []

  for (const cand of pool) {
    const chapterHay = `${cand.chapterTitle || ''} ${cand.subject || ''}`.trim().toLowerCase()
    const fullHay = `${chapterHay} ${cand.title || ''}`.toLowerCase()
    const hay = chapterHay || fullHay
    let score = 0
    for (const w of specWords) {
      if (hay.includes(w)) score += 3
    }
    if (chNum !== null && new RegExp(`\\b(ch|chapter)\\s*0?${chNum}\\b`, 'i').test(hay)) {
      score += 5
    }
    if (score > bestScore) {
      bestScore = score
      matchingGroup = [cand]
    } else if (score === bestScore && score > 0) {
      matchingGroup.push(cand)
    }
  }

  if (matchingGroup.length > 0 && bestScore > 0) {
    const orderedGroup = [...matchingGroup].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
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
  subjects: string[]
  chapters: WeekTestChapterSpec[]
}

export function getScheduledWeeklyTestDays(
  classLevel?: string | null,
  stream?: string | null
): CrashCourseDaySpec[] {
  return getCrashCourseDays(classLevel, stream).filter(
    (d) => d.type === 'sunday_practice' || d.type === 'mock'
  )
}

/**
 * Collects all distinct chapters taught strictly during the week leading up to a Sunday
 * Weekly Combined Test (or Final Mock), so the test mixes every chapter covered that week.
 */
export function getWeekChaptersForTestDay(
  classLevel?: string | null,
  stream?: string | null,
  testDayNumber?: number
): WeekTestScheduleInfo | null {
  const days = getCrashCourseDays(classLevel, stream)
  const testDays = days.filter((d) => d.type === 'sunday_practice' || d.type === 'mock')
  const targetIdx =
    testDayNumber != null
      ? testDays.findIndex((d) => d.dayNumber === testDayNumber)
      : 0
  const resolvedIdx = targetIdx >= 0 ? targetIdx : 0
  const targetDay = testDays[resolvedIdx]
  if (!targetDay) return null

  const prevTestDayNumber = resolvedIdx > 0 ? testDays[resolvedIdx - 1].dayNumber : 0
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

  const cohortStream = normalizeCohortStream(classLevel, stream)
  return {
    examKey: buildWeeklyTestExamKey(classLevel, stream, targetDay.dayNumber),
    classLevel: classLevel?.trim() || 'Class 9',
    stream: cohortStream,
    dayNumber: targetDay.dayNumber,
    weekNumber: resolvedIdx + 1,
    scheduledDate: targetDay.date,
    isFinalMock: targetDay.type === 'mock',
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
  candidates?: ModuleCandidate[]
  existingTasks?: ScheduleTask[]
}): ScheduleTask[] {
  const days = getCrashCourseDays(opts.classLevel, opts.stream)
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
      const weekInfo = getWeekChaptersForTestDay(opts.classLevel, opts.stream, day.dayNumber)
      const weeklyId =
        weekInfo?.examKey || buildWeeklyTestExamKey(opts.classLevel, opts.stream, day.dayNumber)
      const weekNum = weekInfo?.weekNumber || 1
      generated.push({
        id: weeklyId,
        date: day.date,
        start: '10:00',
        durationMin: day.type === 'mock' ? 180 : 90,
        title:
          day.type === 'mock'
            ? `Final Weekly Mock Test: ${day.mockScope}`
            : `Weekly Combined Test (Week ${weekNum}): ${day.mockScope}`,
        subject: 'All Subjects',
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
  opts: { classLevel?: string | null; stream?: string | null; candidates?: ModuleCandidate[] }
): ScheduleState {
  const mergedTasks = buildCrashCourseTasks({
    classLevel: opts.classLevel,
    stream: opts.stream,
    candidates: opts.candidates,
    existingTasks: state.tasks,
  })
  return {
    ...state,
    tasks: mergedTasks,
  }
}

export const CRASH_COURSE_START_ISO = '2026-12-16'
export const CRASH_COURSE_END_ISO = '2027-01-29'

export function defaultCrashCourseSelectedDate(todayIso: string): string {
  if (todayIso < CRASH_COURSE_START_ISO) return CRASH_COURSE_START_ISO
  if (todayIso > CRASH_COURSE_END_ISO) return CRASH_COURSE_END_ISO
  return todayIso
}

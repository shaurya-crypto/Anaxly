// Device-local preferences (things the server profile has no column for).
// Read by the settings page, the app-wide PrefsRuntime and the live classroom.

export const LOCAL_PREFS_KEY = 'anaxly_prefs'
export const PREFS_CHANGE_EVENT = 'anaxly-prefs-change'
/** Same key the in-class speed slider and the audio player use. */
export const TUTOR_SPEED_KEY = 'anaxly_tutor_speed'
/** Set (YYYY-MM-DD) whenever a live class is opened; drives the streak alert. */
export const LAST_STUDY_DAY_KEY = 'anaxly_last_study_day'

export interface LocalPrefs {
  captions: boolean
  noteDensity: 'topper_detailed' | 'summary_keypoints'
  hintLevel: 'minimal' | 'balanced' | 'generous'
  reminders: boolean
  reminderTime: string
  streakAlerts: boolean
  weeklyReport: boolean
  textSize: 'sm' | 'md' | 'lg'
  reduceMotion: boolean
  highContrast: boolean
  dyslexiaFont: boolean
  mascot: boolean
}

export const DEFAULT_PREFS: LocalPrefs = {
  captions: true,
  noteDensity: 'topper_detailed',
  hintLevel: 'balanced',
  reminders: false,
  reminderTime: '18:00',
  streakAlerts: false,
  weeklyReport: false,
  textSize: 'md',
  reduceMotion: false,
  highContrast: false,
  dyslexiaFont: false,
  mascot: true,
}

export function readLocalPrefs(): LocalPrefs {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY)
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS
  } catch {
    return DEFAULT_PREFS
  }
}

export function writeLocalPrefs(p: LocalPrefs) {
  try {
    localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(p))
  } catch {}
  window.dispatchEvent(new CustomEvent(PREFS_CHANGE_EVENT, { detail: p }))
}

export function applyAppearance(p: LocalPrefs) {
  const root = document.documentElement
  root.style.fontSize = p.textSize === 'sm' ? '15px' : p.textSize === 'lg' ? '17.5px' : ''
  root.classList.toggle('reduce-motion', p.reduceMotion)
  root.classList.toggle('high-contrast', p.highContrast)
  root.classList.toggle('dyslexia-font', p.dyslexiaFont)
}

export function readTutorSpeed(): number {
  try {
    const v = parseFloat(localStorage.getItem(TUTOR_SPEED_KEY) || '')
    return !isNaN(v) && v >= 0.75 && v <= 1.3 ? v : 1
  } catch {
    return 1
  }
}

export function localDayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Prompt lines for the live tutor built from the student's note & hint preferences. */
export function prefsPromptLines(p: Pick<LocalPrefs, 'noteDensity' | 'hintLevel'>): string[] {
  return [
    p.noteDensity === 'summary_keypoints'
      ? '- Chalkboard Notes Preference: KEY POINTS — write short bullet summaries, key formulas and boxed results; skip long prose (still show every calculation step of numericals).'
      : '- Chalkboard Notes Preference: DETAILED — full topper layout (Given → Formula → Substitution → Calculation → Boxed answer) with explanations.',
    p.hintLevel === 'minimal'
      ? '- Hint Preference: MINIMAL — when the student is stuck give one small nudge at a time; never reveal the answer before two genuine attempts.'
      : p.hintLevel === 'generous'
      ? '- Hint Preference: GENEROUS — give clear step-by-step hints early and reveal the next step after one attempt.'
      : '- Hint Preference: BALANCED — one guiding hint, then a stronger hint, then walk through the step.',
  ]
}

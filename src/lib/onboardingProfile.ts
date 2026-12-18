import { getStreamOption, isSeniorSecondaryClass, normalizeStreamId } from './streams'

// Strictly Classes 9 to 12 only (CBSE, ICSE, IB)
export const ONBOARDING_VALID_CLASSES = ['Class 9', 'Class 10', 'Class 11', 'Class 12'] as const
export const ONBOARDING_VALID_BOARDS = ['CBSE', 'ICSE', 'IB'] as const
export const ONBOARDING_VALID_LANGUAGES = ['English', 'Hinglish', 'Hindi', 'Spanish', 'French', 'German'] as const
export const ONBOARDING_VALID_STUDY_MEDIUMS = ['English', 'Hindi', 'Other'] as const
export const ONBOARDING_VALID_PACING = ['fast_and_curious', 'steady_and_balanced', 'slow_deep_intuitive'] as const
// Must stay aligned with Postgres constraint `profiles_learning_style_check`
export const ONBOARDING_VALID_STYLES = ['socratic', 'visual', 'auditory', 'direct', 'storytelling'] as const
export const ONBOARDING_VALID_VOICES = ['Sola', 'Leda', 'Puck', 'Aoede', 'Charon', 'Kore', 'Fenrir'] as const

export interface Phase4OnboardingInput {
  fullName: string
  preferredLanguage?: string
  studyMedium?: string
  age?: number | null
  classLevel: string
  stream?: string
  targetBoard: string
  careerAspiration?: string
  learningPace: string
  favoriteSubject?: string
  weakArea?: string
  learningStyle?: string
  preferredVoice?: string
  customVoiceKey?: string
}

export function extractMissingProfileColumn(message?: string | null): string | null {
  if (!message) return null
  const pgrstMatch = message.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column/i)
  if (pgrstMatch?.[1]) return pgrstMatch[1]
  const pgMatch = message.match(/column\s+["']?([a-zA-Z0-9_]+)["']?\s+(?:of relation\s+["']?profiles["']?\s+)?does not exist/i)
  if (pgMatch?.[1]) return pgMatch[1]
  return null
}

export function buildOnboardingProfilePayload(args: {
  userId: string
  userEmail?: string | null
  userMetaFullName?: string | null
  lockedClassLevel?: string | null
  data: Phase4OnboardingInput
}): { error?: string; payload?: Record<string, any>; classLevel?: string; targetBoard?: string; streamOption?: ReturnType<typeof getStreamOption> } {
  const { userId, userEmail, userMetaFullName, lockedClassLevel, data } = args

  const fullName =
    typeof data.fullName === 'string' && data.fullName.trim().length > 0
      ? data.fullName.trim().slice(0, 80)
      : userMetaFullName || 'Student'

  const preferredLanguage =
    typeof data.preferredLanguage === 'string' && (ONBOARDING_VALID_LANGUAGES as readonly string[]).includes(data.preferredLanguage)
      ? data.preferredLanguage
      : 'English'

  const studyMedium =
    typeof data.studyMedium === 'string' && (ONBOARDING_VALID_STUDY_MEDIUMS as readonly string[]).includes(data.studyMedium)
      ? data.studyMedium
      : 'English'

  const age =
    typeof data.age === 'number' && Number.isInteger(data.age) && data.age >= 9 && data.age <= 22
      ? data.age
      : null

  const requestedClass = (ONBOARDING_VALID_CLASSES as readonly string[]).includes(data.classLevel)
    ? data.classLevel
    : 'Class 10'
  const classLevel = lockedClassLevel || requestedClass
  const targetBoard = (ONBOARDING_VALID_BOARDS as readonly string[]).includes(data.targetBoard)
    ? data.targetBoard
    : 'CBSE'

  const streamId = isSeniorSecondaryClass(classLevel) ? normalizeStreamId(data.stream) : null
  if (isSeniorSecondaryClass(classLevel) && !streamId) {
    return { error: 'Please choose your Class 11/12 stream before continuing.' }
  }
  const streamOption = streamId ? getStreamOption(streamId) : null

  const careerAspiration =
    typeof data.careerAspiration === 'string' ? data.careerAspiration.trim().slice(0, 100) : ''

  const learningPace = (ONBOARDING_VALID_PACING as readonly string[]).includes(data.learningPace)
    ? data.learningPace
    : 'steady_and_balanced'

  const favoriteSubject = streamOption
    ? streamOption.primarySubject
    : typeof data.favoriteSubject === 'string' && data.favoriteSubject.trim().length > 0
      ? data.favoriteSubject.trim().slice(0, 50)
      : 'Physics'

  const weakArea =
    typeof data.weakArea === 'string' && data.weakArea.trim().length > 0
      ? data.weakArea.trim().slice(0, 80)
      : streamOption?.subjects?.[1] || 'Mathematics'

  const learningStyle =
    typeof data.learningStyle === 'string' && (ONBOARDING_VALID_STYLES as readonly string[]).includes(data.learningStyle)
      ? data.learningStyle
      : 'socratic'

  const preferredVoice =
    typeof data.preferredVoice === 'string' && (ONBOARDING_VALID_VOICES as readonly string[]).includes(data.preferredVoice)
      ? data.preferredVoice
      : 'Sola'

  const payload: Record<string, any> = {
    id: userId,
    email: (typeof userEmail === 'string' && userEmail.trim()) || `${userId}@anaxly.local`,
    full_name: fullName,
    preferred_language: preferredLanguage,
    study_medium: studyMedium,
    age,
    class_level: classLevel,
    stream: streamId,
    target_board: targetBoard,
    career_aspiration: careerAspiration,
    learning_pace: learningPace,
    favorite_subject: favoriteSubject,
    strong_subjects: streamOption ? streamOption.subjects : [favoriteSubject],
    weak_subjects: [weakArea],
    learning_style: learningStyle,
    preferred_teacher_voice: preferredVoice,
    onboarding_completed: true,
    updated_at: new Date().toISOString(),
  }

  return { payload, classLevel, targetBoard, streamOption }
}

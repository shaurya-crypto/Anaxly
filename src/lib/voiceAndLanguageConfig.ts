import { GeminiVoice } from '@/types/liveSession'

/**
 * Standard supported language locales for Indian School Board Students (CBSE, ICSE, IB).
 * Passing ["en-IN", "hi-IN"] to the Gemini Live speechConfig and transcription parameters
 * ensures natural Indian English and Hindi inflection regardless of the selected prebuilt voice.
 */
export const DEFAULT_SUPPORTED_LANGUAGES: string[] = ['en-IN', 'hi-IN']

export interface VoiceOption {
  id: GeminiVoice
  name: string
  gender: 'female' | 'male'
  label: string
  desc: string
  bestLanguages: string[]
  isRecommended?: boolean
  inflection: string
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: 'Sola',
    name: 'Sola',
    gender: 'female',
    label: 'Sola — Warm, relaxed, natural educational tutor (Default)',
    desc: 'Warm, relaxed, steady conversational educational tutor voice built for clear step-by-step explanations.',
    bestLanguages: ['English', 'Hinglish', 'Hindi', 'Spanish', 'French', 'German'],
    isRecommended: true,
    inflection: 'warm, relaxed, natural conversational educational tutor',
  },
  {
    id: 'Charon',
    name: 'Charon',
    gender: 'male',
    label: 'Charon — Realistic, calm, authoritative male mentor',
    desc: 'Calm, authoritative, deeply patient pedagogical male mentor with articulate cadence for step-by-step problem solving.',
    bestLanguages: ['English', 'Hinglish', 'Hindi', 'German', 'Spanish', 'French'],
    isRecommended: true,
    inflection: 'realistic, calm, authoritative, deeply patient pedagogical male mentor',
  },
  {
    id: 'Puck',
    name: 'Puck',
    gender: 'male',
    label: 'Puck — Upbeat, lively, energetic Indian inflection',
    desc: 'Upbeat, energetic, and engaging cadence with crisp Indian English and Hindi pronunciation.',
    bestLanguages: ['English', 'Hinglish', 'Hindi'],
    isRecommended: true,
    inflection: 'upbeat, lively Indian inflection with high engagement',
  },
  {
    id: 'Fenrir',
    name: 'Fenrir',
    gender: 'male',
    label: 'Fenrir — Confident, energetic, and direct',
    desc: 'Confident, assertive, and direct tone that keeps students attentive.',
    bestLanguages: ['English', 'Spanish'],
    inflection: 'direct, confident cadence',
  },
  {
    id: 'Leda',
    name: 'Leda',
    gender: 'female',
    label: 'Leda — Warm, youthful, natural Indian inflection',
    desc: 'Youthful, warm, and natural conversational cadence with fluid Indian English and Hindi inflection.',
    bestLanguages: ['English', 'Hinglish', 'Hindi'],
    inflection: 'fluid, natural Indian inflection with warm encouraging tone',
  },
  {
    id: 'Aoede',
    name: 'Aoede',
    gender: 'female',
    label: 'Aoede — Breezy, relaxed, and methodical mentor',
    desc: 'Breezy, relaxed, and methodical tone for steady conceptual derivations.',
    bestLanguages: ['English', 'French', 'Spanish'],
    inflection: 'clear, relaxed international cadence',
  },
  {
    id: 'Kore',
    name: 'Kore',
    gender: 'female',
    label: 'Kore — Crisp, attentive, and academically clear',
    desc: 'Gentle, structured, and academically lucid explanations.',
    bestLanguages: ['English', 'German'],
    inflection: 'crisp, attentive cadence',
  },
]

export interface LanguageVoiceMapping {
  language: string
  primaryLanguageCode: string
  supportedLanguageCodes: string[]
  recommendedVoices: GeminiVoice[]
  defaultVoice: GeminiVoice
  accentPromptInstruction: string
}

export const LANGUAGE_VOICE_CONFIGS: Record<string, LanguageVoiceMapping> = {
  English: {
    language: 'English',
    primaryLanguageCode: 'en-IN',
    supportedLanguageCodes: ['en-IN', 'hi-IN'],
    recommendedVoices: ['Sola', 'Charon', 'Puck', 'Leda'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in English with a natural, fluid, and authentic Indian accent (en-IN). Use standard Indian educational terminology (sums, steps, marks, derivations) with warm, articulate clarity, and absolutely no complex, academic, or high-vocabulary words. Be friendly and conversational.',
  },
  'English (Indian)': {
    language: 'English (Indian)',
    primaryLanguageCode: 'en-IN',
    supportedLanguageCodes: ['en-IN', 'hi-IN'],
    recommendedVoices: ['Sola', 'Charon', 'Puck', 'Leda'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in English with a natural, fluid, and authentic Indian accent (en-IN). Use standard Indian educational terminology (sums, steps, marks, derivations) with warm, articulate clarity, and absolutely no complex, academic, or high-vocabulary words. Be friendly and conversational.',
  },
  'English (British)': {
    language: 'English (British)',
    primaryLanguageCode: 'en-GB',
    supportedLanguageCodes: ['en-GB', 'en-US'],
    recommendedVoices: ['Sola', 'Charon', 'Fenrir'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in English with a polished, measured British academic accent (en-GB) and scholastic poise.',
  },
  'English (US)': {
    language: 'English (US)',
    primaryLanguageCode: 'en-US',
    supportedLanguageCodes: ['en-US', 'en-GB'],
    recommendedVoices: ['Sola', 'Charon', 'Fenrir'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in clear, warm, engaging American English (en-US) with enthusiastic pedagogical inflection.',
  },
  Hinglish: {
    language: 'Hinglish',
    primaryLanguageCode: 'hi-IN',
    supportedLanguageCodes: ['hi-IN', 'en-IN'],
    recommendedVoices: ['Sola', 'Puck', 'Leda', 'Charon'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in natural, authentic Indian Hinglish with a 100% native North/Urban-Indian accent (hi-IN + en-IN). Pronounce Hindi words with genuine native Hindi phonology (soft dental त/द/थ/ध and retroflex ट/ड, natural rhythm — internally vocalize Hindi words as Devanagari, NEVER in an American/British/foreign accent reading Romanized text). Use crisp Indian English for technical terms (Force, Velocity, Equation).',
  },
  Hindi: {
    language: 'Hindi',
    primaryLanguageCode: 'hi-IN',
    supportedLanguageCodes: ['hi-IN', 'en-IN'],
    recommendedVoices: ['Sola', 'Puck', 'Leda', 'Charon'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in 100% pure, fluent native Indian Hindi (hi-IN) with a warm, natural North-Indian mother-tongue accent — authentic dental (त/द/थ/ध) and retroflex (ट/ड/ठ/ढ) consonants, natural अनुस्वार, and effortless Indian intonation. NEVER speak Hindi with an American, British, or foreigner accent; vocalize every Hindi sentence naturally in Devanagari phonology.',
  },
  Spanish: {
    language: 'Spanish',
    primaryLanguageCode: 'es-ES',
    supportedLanguageCodes: ['es-ES', 'es-419', 'en-US'],
    recommendedVoices: ['Sola', 'Charon', 'Fenrir', 'Aoede'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in clear, warm Castilian or neutral Latin American Spanish with engaging scholastic cadence.',
  },
  French: {
    language: 'French',
    primaryLanguageCode: 'fr-FR',
    supportedLanguageCodes: ['fr-FR', 'en-US'],
    recommendedVoices: ['Sola', 'Charon', 'Aoede'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in articulate, standard French with warm, encouraging scholastic cadence.',
  },
  German: {
    language: 'German',
    primaryLanguageCode: 'de-DE',
    supportedLanguageCodes: ['de-DE', 'en-US'],
    recommendedVoices: ['Sola', 'Charon', 'Kore'],
    defaultVoice: 'Sola',
    accentPromptInstruction:
      'Speak in clear, structured standard German (Hochdeutsch) with precise academic pronunciation.',
  },
}

export const MALE_AVATAR_DEFAULT_ID = '80459b57-2d66-4ca7-8682-59e1c649bc53'
export const FEMALE_AVATAR_DEFAULT_ID = '20cfe7d7-cfd7-43ee-9301-72a7c7056eaf'

const KNOWN_MALE_AVATAR_IDS = new Set([
  '80459b57-2d66-4ca7-8682-59e1c649bc53',
  'a6d08e06-038a-4b32-84ae-b02e0f0f1140',
])

const KNOWN_FEMALE_AVATAR_IDS = new Set([
  '20cfe7d7-cfd7-43ee-9301-72a7c7056eaf',
  'd9c96b08-b2ca-48ef-b458-5c4471d9fe09',
])

export function getVoiceGender(voiceName?: string | null): 'male' | 'female' {
  const v = (voiceName || '').trim().toLowerCase()
  if (v === 'sola' || v === 'en-us-sola' || v === 'leda' || v === 'aoede' || v === 'kore') {
    return 'female'
  }
  return 'male'
}

export function isFemaleAvatarId(avatarId?: string | null): boolean {
  const id = (avatarId || '').trim().toLowerCase()
  return KNOWN_FEMALE_AVATAR_IDS.has(id)
}

export function resolveAvatarIdForVoice(
  voiceName?: string | null,
  currentAvatarId?: string | null
): string {
  const gender = getVoiceGender(voiceName)
  const current = (currentAvatarId || '').trim()
  if (gender === 'female') {
    return isFemaleAvatarId(current) ? current : FEMALE_AVATAR_DEFAULT_ID
  }
  if (current && !isFemaleAvatarId(current) && KNOWN_MALE_AVATAR_IDS.has(current)) {
    return current
  }
  return MALE_AVATAR_DEFAULT_ID
}

export function resolveDefaultVoiceForAvatar(
  faceId?: string | null,
  preferredLanguage?: string | null
): GeminiVoice {
  const id = (faceId || '').trim().toLowerCase()
  const langLow = (preferredLanguage || '').trim().toLowerCase()
  // Explicit male teacher avatars (Prof. Vikram Raman, Prof. Marcus Chen)
  if (KNOWN_MALE_AVATAR_IDS.has(id)) {
    if (langLow.includes('hindi') || langLow.includes('hinglish')) {
      return 'Puck'
    }
    return 'Charon'
  }
  // Female avatars & global default resolve to Sola
  return 'Sola'
}

/**
 * Returns the optimal language parameters and matching voice personas
 * for a student's chosen language.
 */
export function getLanguageVoiceConfig(languageName?: string | null): LanguageVoiceMapping {
  if (!languageName) {
    return LANGUAGE_VOICE_CONFIGS['English']
  }
  const normalized = languageName.trim().toLowerCase()
  if (normalized.includes('british') || normalized.includes('en-gb') || normalized.includes('uk')) {
    return LANGUAGE_VOICE_CONFIGS['English (British)']
  }
  if (normalized.includes('american') || normalized.includes('en-us') || normalized.includes('us')) {
    return LANGUAGE_VOICE_CONFIGS['English (US)']
  }
  if (normalized.includes('indian') || normalized.includes('en-in')) {
    return LANGUAGE_VOICE_CONFIGS['English (Indian)']
  }
  if (normalized.includes('hinglish') || normalized.includes('bilingual')) {
    return LANGUAGE_VOICE_CONFIGS['Hinglish']
  }
  if (normalized.includes('hindi')) {
    return LANGUAGE_VOICE_CONFIGS['Hindi']
  }
  if (normalized.includes('spanish')) {
    return LANGUAGE_VOICE_CONFIGS['Spanish']
  }
  if (normalized.includes('french')) {
    return LANGUAGE_VOICE_CONFIGS['French']
  }
  if (normalized.includes('german')) {
    return LANGUAGE_VOICE_CONFIGS['German']
  }
  return LANGUAGE_VOICE_CONFIGS['English']
}

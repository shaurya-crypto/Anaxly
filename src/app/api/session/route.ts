import { NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { checkRateLimit, getClientIp } from '@/lib/rateLimit'
import { getLanguageVoiceConfig } from '@/lib/voiceAndLanguageConfig'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { checkServerModuleAccess } from '@/lib/serverClassAccess'

export async function GET(req: Request) {
  try {
    // 1. IP rate check
    const ip = getClientIp(req)
    const ipLimit = checkRateLimit({
      key: `session_ip:${ip}`,
      maxRequests: 30,
      windowMs: 60 * 1000,
    })
    if (!ipLimit.success) {
      return NextResponse.json(
        { error: 'Too many session requests from this IP. Please wait a moment.' },
        { status: 429 }
      )
    }

    // 2. Authenticate the student
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized: Student login required' },
        { status: 401 }
      )
    }

    // 3. Per-student rate limiter: max 10 mints per minute
    const userLimit = checkRateLimit({
      key: `session_user:${user.id}`,
      maxRequests: 10,
      windowMs: 60 * 1000,
    })
    if (!userLimit.success) {
      return NextResponse.json(
        { error: 'Session request limit exceeded. Please wait a minute.' },
        { status: 429 }
      )
    }

    // 3b. Enforce Main Course lock & Crash Course day-by-day drip lock server-side before minting a token
    const url = new URL(req.url)
    const moduleId = url.searchParams.get('moduleId')?.trim()
    const toolSlug = url.searchParams.get('tool')?.trim() || null
    if (moduleId) {
      const access = await checkServerModuleAccess(supabase, user, moduleId, { toolSlug })
      if (!access.allowed) {
        return NextResponse.json(
          {
            error: access.message,
            reason: access.reason,
            scheduledDate: access.scheduledDate,
            courseMode: access.courseMode,
          },
          { status: 403 }
        )
      }
    }

    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured in server environment.' },
        { status: 500 }
      )
    }

    // 4. Fetch student's preferred teacher voice, language & full onboarding dossier from cached profile
    let voiceName = 'Leda'
    let preferredLanguage = 'English'
    const profile = await getCachedUserProfile(supabase, user.id)

    if (profile?.preferred_teacher_voice) {
      voiceName = profile.preferred_teacher_voice
    }
    if (profile?.preferred_language) {
      preferredLanguage = profile.preferred_language
    }

    const studentProfile = {
      fullName: profile?.full_name || 'Student',
      classLevel: profile?.class_level || 'Class 9',
      targetBoard: profile?.target_board || 'CBSE',
      learningPace: profile?.learning_pace || 'steady_and_balanced',
      weakArea: profile?.weak_area || '',
      favoriteSubject: profile?.favorite_subject || '',
      learningStyle: profile?.learning_style || 'socratic',
      careerAspiration: profile?.career_aspiration || '',
      studyMedium: profile?.study_medium || 'English',
    }

    const langVoiceConfig = getLanguageVoiceConfig(preferredLanguage)
    const supportedLanguages = langVoiceConfig.supportedLanguageCodes || ['en-IN', 'hi-IN']
    const languageCode = langVoiceConfig.primaryLanguageCode || 'en-IN'

    // 5. Mint single-use ephemeral auth token for live classroom session (v1alpha required by @google/genai@2.27.0)
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1alpha' } })
    const token = await ai.authTokens.create({
      config: {
        uses: 1, // Single-use session token
        expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(), // 30-min lifespan
        newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(), // 60s connection window
      },
    })

    if (!token?.name) {
      throw new Error('Failed to mint valid ephemeral token name from Google API.')
    }

    // Low latency invariant: Do NOT use gemini-3.8-live-extended; strictly keep gemini-3.8-live for instantaneous speech
    const liveModel = 'gemini-3.8-live'
    const thinkingLevel = undefined

    // ZERO API KEY EXPOSURE: Return only the temporary ephemeral token with student profile
    return NextResponse.json({
      token: token.name,
      model: liveModel,
      thinkingLevel,
      voiceName,
      preferredLanguage,
      supportedLanguages,
      languageCode,
      studentProfile,
    })
  } catch (err: any) {
    console.error('[Session API] Error minting ephemeral token:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to initialize secure tutoring session.' },
      { status: 500 }
    )
  }
}

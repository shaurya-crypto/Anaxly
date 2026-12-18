import { NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { getLanguageVoiceConfig } from '@/lib/voiceAndLanguageConfig'
import { getCachedUserProfile } from '@/lib/cache/dataCache'
import { checkServerModuleAccess } from '@/lib/serverClassAccess'
import {
  evaluateLiveClassLimits,
  MAX_CLASS_DURATION_SECONDS,
} from '@/lib/abuseAndSessionLimits'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    // 1. Distributed IP rate check (prevents unauthenticated floods)
    const ipBlocked = await enforceApiRateLimit({
      req,
      routeKey: 'live_session_ip',
      ipLimit: 40,
      windowSeconds: 60,
      errorMessage: 'Too many live session requests from this network. Please wait a moment.',
    })
    if (ipBlocked) return ipBlocked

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

    const profile = await getCachedUserProfile(supabase, user.id)
    const entitlement = await getWaitlistEntitlementForEmail(user.email)
    const hasUnlimitedGrant = Boolean(
      entitlement.unlimitedAccess ||
        entitlement.unlockAllCrashDays ||
        (String(profile?.limit_type || '').toLowerCase() === 'unlimited' &&
          typeof profile?.max_requests === 'number' &&
          profile.max_requests >= 999999)
    )

    // 3. Per-student persistent burst rate limiter (allows pause/resume & mobile network drops cleanly)
    if (!hasUnlimitedGrant) {
      const userBlocked = await enforceApiRateLimit({
        req,
        routeKey: 'live_session_user',
        userId: user.id,
        userLimit: 12,
        windowSeconds: 60,
        errorMessage: 'Session start rate limit exceeded. Please wait a minute before reconnecting.',
      })
      if (userBlocked) return userBlocked
    }

    // 3b. Enforce Main Course lock, Crash Course day-by-day drip lock, abuse blocks,
    // and daily/hourly live session caps before minting an ephemeral Gemini Live token.
    const url = new URL(req.url)
    const moduleId = url.searchParams.get('moduleId')?.trim()
    const toolSlug = url.searchParams.get('tool')?.trim() || null
    const isReconnect = url.searchParams.get('reconnect') === '1'
    let sessionLimits: any = null

    if (moduleId) {
      const access = await checkServerModuleAccess(supabase, user, moduleId, {
        toolSlug,
        recordSessionStart: true,
        isReconnect,
      })
      sessionLimits = access.sessionLimits || null
      if (!access.allowed) {
        const statusCode = access.reason === 'rate_limited' ? 429 : 403
        return NextResponse.json(
          {
            error: access.message,
            reason: access.reason,
            scheduledDate: access.scheduledDate,
            courseMode: access.courseMode,
            sessionLimits,
          },
          { status: statusCode }
        )
      }
    } else {
      const profileHasCrash =
        typeof profile?.subscription_tier === 'string' &&
        /^(crash_course|crash9|crash10|crash11|crash12)$/i.test(profile.subscription_tier.trim())
      const limits = await evaluateLiveClassLimits({
        userId: user.id,
        hasCrashCourse: Boolean(entitlement.hasCrashCourse || profileHasCrash),
        isTestUser: false,
        unlimitedAccess: hasUnlimitedGrant,
        isToolSession: Boolean(toolSlug),
        profile,
        isReconnect,
        recordStart: true,
      })
      sessionLimits = limits
      if (!limits.allowed) {
        return NextResponse.json(
          {
            error: limits.message,
            reason: limits.reason,
            sessionLimits: limits,
          },
          { status: limits.reason === 'rate_limited' ? 429 : 403 }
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
    let voiceName = 'Sola'
    let preferredLanguage = 'English'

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
    const tokenLifespanMs = Math.min(
      30 * 60 * 1000,
      Math.max(5 * 60 * 1000, (sessionLimits?.sessionMaxDurationSeconds || MAX_CLASS_DURATION_SECONDS) * 1000)
    )

    // 5. Mint single-use ephemeral auth token for live classroom session (v1beta required for gemini-live-1)
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } })
    const token = await ai.authTokens.create({
      config: {
        uses: 1, // Single-use session token
        expireTime: new Date(Date.now() + tokenLifespanMs).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(), // 60s connection window
      },
    })

    if (!token?.name) {
      throw new Error('Failed to mint valid ephemeral token name from Google API.')
    }

    const liveModel = 'gemini-live-1'
    const thinkingLevel = 'MINIMAL'

    // ZERO API KEY EXPOSURE: Return only the temporary ephemeral token with student profile & session limits
    return NextResponse.json({
      token: token.name,
      model: liveModel,
      thinkingLevel,
      voiceName,
      preferredLanguage,
      supportedLanguages,
      languageCode,
      studentProfile,
      sessionLimits,
    })
  } catch (err: any) {
    console.error('[Session API] Error minting ephemeral token:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to initialize secure tutoring session.' },
      { status: 500 }
    )
  }
}

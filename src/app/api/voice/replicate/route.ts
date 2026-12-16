import { NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { checkUserAbuseStatus } from '@/lib/abuseAndSessionLimits'

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'voice_replicate',
      userId: user.id,
      ipLimit: 10,
      userLimit: 5,
      windowSeconds: 60,
      errorMessage: 'Too many voice cloning requests. Please wait a minute.',
    })
    if (limited) return limited

    const abuse = await checkUserAbuseStatus(user.id)
    if (abuse.blocked) {
      return NextResponse.json({ error: abuse.message, code: 'ABUSE_BLOCKED' }, { status: 403 })
    }

    let body: any
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 })
    }

    const { audioSample, consentAudio } = body || {}
    if (!audioSample || typeof audioSample !== 'string') {
      return NextResponse.json(
        { error: 'Missing audioSample (base64-encoded audio is required).' },
        { status: 400 }
      )
    }
    if (!consentAudio || typeof consentAudio !== 'string') {
      return NextResponse.json(
        { error: 'Please record the spoken consent statement aloud as well as your voice sample.' },
        { status: 400 }
      )
    }

    const extractAudioPayload = (raw: string) => {
      const trimmed = raw.trim()
      const m = trimmed.match(/^data:(audio\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]+)$/i)
      if (m) {
        return { mimeType: m[1].toLowerCase(), data: m[2].trim() }
      }
      return { mimeType: 'audio/wav', data: trimmed.replace(/^data:[^,]+,/, '').trim() }
    }

    const source = extractAudioPayload(audioSample)
    const consent = extractAudioPayload(consentAudio)

    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Voice replication service is not configured yet.' },
        { status: 503 }
      )
    }

    try {
      const ai = new GoogleGenAI({ apiKey })
      const replicatedVoice = await ai.voices.create({
        store: false,
        voice: {
          model: 'gemini-3.8-flash-tts',
          type: 'replicated' as any,
          replicated: {
            source_audio: {
              mime_type: source.mimeType,
              data: source.data,
            },
            consent_audio: {
              mime_type: consent.mimeType,
              data: consent.data,
            },
          },
        },
      })

      const voiceKey =
        (replicatedVoice as any).voice_key ||
        (replicatedVoice as any).voiceKey ||
        (replicatedVoice as any).key ||
        (replicatedVoice as any).id ||
        null

      if (!voiceKey) {
        return NextResponse.json(
          { error: 'Could not generate a replicated voice key from this audio.' },
          { status: 502 }
        )
      }

      return NextResponse.json({
        success: true,
        voiceKey,
      })
    } catch (genAiErr: any) {
      const msg = String(genAiErr?.message || '')
      if (msg.includes('FINISH_REASON_INPUT_VR_TAKEDOWN') || genAiErr?.statusCode === 400) {
        console.warn('[api/voice/replicate] Consent verification failed (400).')
        return NextResponse.json(
          {
            error:
              'Consent verification failed: please record yourself clearly reading the exact consent sentence shown on screen.',
          },
          { status: 400 }
        )
      }
      console.error('[api/voice/replicate] Upstream error:', msg || genAiErr)
      return NextResponse.json(
        { error: 'Could not verify voice sample right now. You can continue with Charon (Default).' },
        { status: 502 }
      )
    }
  } catch (err: any) {
    console.error('[api/voice/replicate] Internal error:', err)
    return NextResponse.json(
      { error: err?.message || 'Internal server error processing voice replication' },
      { status: 500 }
    )
  }
}

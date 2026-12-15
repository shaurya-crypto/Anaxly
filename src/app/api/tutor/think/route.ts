import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { checkAndRecordPayloadAbuse } from '@/lib/abuseAndSessionLimits'
import { runPedagogicalThinkEngine, TutorThinkInputSchema } from '@/lib/tutor/thinkEngine'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized: Student session required.' },
        { status: 401 }
      )
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'tutor_think',
      userId: user.id,
      ipLimit: 50,
      userLimit: 25,
      windowSeconds: 60,
      errorMessage: 'Tutor think rate limit exceeded. Please wait a moment.',
    })
    if (limited) return limited

    const body = await req.json()
    const parsed = TutorThinkInputSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid think payload', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const abuseGuard = await checkAndRecordPayloadAbuse({
      userId: user.id,
      text: [parsed.data.studentMessage, parsed.data.questionOrTopic].filter(Boolean).join('\n'),
      source: 'tutor-think',
    })
    if (!abuseGuard.allowed) {
      return NextResponse.json({ error: abuseGuard.message, code: abuseGuard.reason }, { status: abuseGuard.status })
    }

    const plan = await runPedagogicalThinkEngine(parsed.data)
    return NextResponse.json({ success: true, ...plan })
  } catch (err: any) {
    console.error('[/api/tutor/think] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to compute pedagogical teaching move.' },
      { status: 500 }
    )
  }
}

import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { resolveCanonicalToolSlug } from '@/lib/tools/toolsCatalog'
import { LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN } from '@/lib/tokens/tokenPricing'
import { chargeUserTokens } from '@/lib/tokens/serverTokenWallet'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'tokens_consume',
      userId: user.id,
      ipLimit: 60,
      userLimit: 30,
      windowSeconds: 60,
      errorMessage: 'Too many billing requests.',
    })
    if (limited) return limited

    const body = await req.json().catch(() => ({}))
    const reason = String(body?.reason || '').trim()
    const toolSlug = resolveCanonicalToolSlug(body?.toolSlug) || 'sketch-pad'
    const sessionRunId = String(body?.sessionRunId || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64)
    const minuteIndex = Math.max(1, Math.min(240, Math.floor(Number(body?.minuteIndex) || 1)))

    if (reason !== 'live_tool_minute') {
      return NextResponse.json({ ok: false, error: 'Unsupported token consume reason.' }, { status: 400 })
    }
    if (!sessionRunId) {
      return NextResponse.json({ ok: false, error: 'sessionRunId is required.' }, { status: 400 })
    }

    const idempotencyKey = `live_tool:${user.id}:${sessionRunId}:m:${minuteIndex}`
    const result = await chargeUserTokens({
      user,
      amount: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
      idempotencyKey,
      metadata: {
        reason: 'live_tool_minute',
        toolSlug,
        sessionRunId,
        minuteIndex,
      },
    })

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: result.insufficient ? 'INSUFFICIENT_TOKENS' : 'BILLING_ERROR',
          error: result.insufficient
            ? 'Your study tokens ran out. Top up your balance to continue live tool explanations.'
            : result.error || 'Unable to deduct token.',
          balance: result.balance,
          required: LIVE_TOOL_EXPLANATION_TOKENS_PER_MIN,
        },
        { status: result.insufficient ? 402 : 500 }
      )
    }

    return NextResponse.json({
      ok: true,
      balance: result.balance,
      charged: result.charged,
      alreadyProcessed: result.alreadyProcessed,
    })
  } catch (err: any) {
    console.warn('[Tokens Consume API] Error:', err?.message || err)
    return NextResponse.json({ ok: false, error: 'Failed to process token usage.' }, { status: 500 })
  }
}

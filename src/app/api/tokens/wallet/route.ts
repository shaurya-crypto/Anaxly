import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'
import { enforceApiRateLimit } from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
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
      routeKey: 'tokens_wallet',
      userId: user.id,
      ipLimit: 60,
      userLimit: 35,
      windowSeconds: 60,
    })
    if (limited) return limited

    const wallet = await ensureAndGetUserWallet(user)
    return NextResponse.json({
      ok: true,
      balance: wallet.balance,
      crashBonusGranted: wallet.crashBonusGranted,
      hasCrashCourse: wallet.hasCrashCourse,
      transactions: wallet.transactions,
    })
  } catch (err: any) {
    console.warn('[Tokens Wallet API] Error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: 'Unable to load token wallet right now.' },
      { status: 500 }
    )
  }
}

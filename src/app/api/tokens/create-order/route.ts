import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { getDashboardTokenPack } from '@/lib/tokens/tokenPricing'
import { getRazorpayCredentials, razorpayBasicAuthHeader } from '@/lib/tokens/serverTokenWallet'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user || !user.email) {
      return NextResponse.json(
        { ok: false, error: 'Please sign in before purchasing tokens.' },
        { status: 401 }
      )
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'rzp_tokens_order',
      userId: user.id,
      ipLimit: 20,
      userLimit: 10,
      windowSeconds: 60,
      errorMessage: 'Too many checkout attempts. Please wait a minute and try again.',
    })
    if (limited) return limited

    const body = await req.json().catch(() => ({}))
    const pack = getDashboardTokenPack(body?.packId)
    if (!pack) {
      return NextResponse.json({ ok: false, error: 'Please choose a valid token pack.' }, { status: 400 })
    }

    const { keyId, keySecret, publicKeyId } = getRazorpayCredentials()
    const email = user.email.trim().toLowerCase()
    const receipt = `anx_tok_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`

    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: razorpayBasicAuthHeader(keyId, keySecret),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: pack.amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          userId: user.id,
          email,
          productType: 'token_pack',
          tokenPackId: pack.id,
          tokens: String(pack.tokens),
          source: 'anaxly-dashboard',
        },
      }),
    })

    if (!rzpRes.ok) {
      const errText = await rzpRes.text().catch(() => '')
      console.error('[Razorpay Create Order] Gateway error:', rzpRes.status, errText)
      return NextResponse.json(
        { ok: false, error: 'Could not initialize Razorpay checkout. Please try again.' },
        { status: 502 }
      )
    }

    const rzpOrder = await rzpRes.json()
    const orderId = String(rzpOrder?.id || '').trim()
    if (!orderId) {
      return NextResponse.json(
        { ok: false, error: 'Invalid order response received from payment gateway.' },
        { status: 502 }
      )
    }

    const admin = createAdminClient()
    const { error: insertErr } = await admin.from('waitlist_orders').insert({
      order_id: orderId,
      user_id: user.id,
      email,
      product_type: 'token_pack',
      token_pack_id: pack.id,
      plan: null,
      billing_cycle: null,
      base_amount_paise: pack.amountPaise,
      discount_paise: 0,
      final_amount_paise: pack.amountPaise,
      currency: 'INR',
      status: 'created',
      metadata: {
        receipt,
        user_id: user.id,
        pack_name: pack.name,
        tokens: pack.tokens,
        source: 'dashboard_token_store',
      },
    })

    if (insertErr) {
      console.error('[Razorpay Create Order] DB insert failed:', insertErr.message)
      return NextResponse.json(
        { ok: false, error: 'Unable to record order in database.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      ok: true,
      orderId,
      amountPaise: pack.amountPaise,
      currency: 'INR',
      keyId: publicKeyId,
      pack: {
        id: pack.id,
        name: pack.name,
        tokens: pack.tokens,
        priceInr: pack.priceInr,
      },
    })
  } catch (err: any) {
    console.error('[Razorpay Create Order] Unexpected error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: err?.message || 'Unable to start Razorpay checkout.' },
      { status: 500 }
    )
  }
}

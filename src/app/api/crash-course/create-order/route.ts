import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { getWaitlistEntitlementForEmail } from '@/lib/waitlistEntitlement'
import { getRazorpayCredentials, razorpayBasicAuthHeader } from '@/lib/tokens/serverTokenWallet'

export const dynamic = 'force-dynamic'

const CRASH_PLAN_PRICES = {
  crash9: { id: 'crash9', cls: 9, name: 'Crash Course (Class 9)', priceInr: 4499, amountPaise: 449900 },
  crash10: { id: 'crash10', cls: 10, name: 'Crash Course (Class 10)', priceInr: 4999, amountPaise: 499900 },
  crash11: { id: 'crash11', cls: 11, name: 'Crash Course (Class 11)', priceInr: 5999, amountPaise: 599900 },
  crash12: { id: 'crash12', cls: 12, name: 'Crash Course (Class 12)', priceInr: 6999, amountPaise: 699900 },
} as const

type CrashPlanKey = keyof typeof CRASH_PLAN_PRICES

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user || !user.email) {
      return NextResponse.json(
        { ok: false, error: 'Please sign in before enrolling in the Crash Course.' },
        { status: 401 }
      )
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'rzp_cc_order',
      userId: user.id,
      ipLimit: 20,
      userLimit: 10,
      windowSeconds: 60,
      errorMessage: 'Too many checkout attempts. Please wait a minute and try again.',
    })
    if (limited) return limited

    const body = await req.json().catch(() => ({}))
    const rawPlanId = typeof body?.planId === 'string' ? body.planId.trim() : ''
    if (!(rawPlanId in CRASH_PLAN_PRICES)) {
      return NextResponse.json(
        { ok: false, error: 'Please select a valid Crash Course class plan.' },
        { status: 400 }
      )
    }

    const plan = CRASH_PLAN_PRICES[rawPlanId as CrashPlanKey]
    const email = user.email.trim().toLowerCase()

    const existing = await getWaitlistEntitlementForEmail(email)
    if (existing.hasCrashCourse) {
      return NextResponse.json(
        {
          ok: false,
          error: `Your account is already enrolled in ${existing.lockedClassLevel || 'the Crash Course'}.`,
        },
        { status: 409 }
      )
    }

    const { keyId, keySecret, publicKeyId } = getRazorpayCredentials()
    const receipt = `anx_cc_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`

    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: razorpayBasicAuthHeader(keyId, keySecret),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: plan.amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          userId: user.id,
          email,
          productType: 'crash_course',
          plan: plan.id,
          classLevel: `Class ${plan.cls}`,
          source: 'anaxly-pricing',
        },
      }),
    })

    if (!rzpRes.ok) {
      const errText = await rzpRes.text().catch(() => '')
      console.error('[Crash Course Create Order] Gateway error:', rzpRes.status, errText)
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
    // Satisfies waitlist_orders_product_shape_check: product_type='crash_course', plan='crash9..12', billing_cycle='monthly', token_pack_id=null
    const { error: insertErr } = await admin.from('waitlist_orders').insert({
      order_id: orderId,
      user_id: user.id,
      email,
      product_type: 'crash_course',
      plan: plan.id,
      billing_cycle: 'monthly',
      token_pack_id: null,
      base_amount_paise: plan.amountPaise,
      discount_paise: 0,
      final_amount_paise: plan.amountPaise,
      currency: 'INR',
      status: 'created',
      metadata: {
        receipt,
        user_id: user.id,
        class_level: `Class ${plan.cls}`,
        source: 'pricing_crash_course',
      },
    })

    if (insertErr) {
      console.error('[Crash Course Create Order] DB insert failed:', insertErr.message)
      return NextResponse.json(
        { ok: false, error: 'Unable to record order in database.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      ok: true,
      orderId,
      amountPaise: plan.amountPaise,
      currency: 'INR',
      keyId: publicKeyId,
      plan,
    })
  } catch (err: any) {
    console.error('[Crash Course Create Order] Unexpected error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: err?.message || 'Unable to start Razorpay checkout.' },
      { status: 500 }
    )
  }
}

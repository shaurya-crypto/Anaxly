import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { invalidateUserProfileCache } from '@/lib/cache/dataCache'
import { invalidateWaitlistEntitlementCache } from '@/lib/waitlistEntitlement'
import { verifyRazorpayHmacSignature } from '@/lib/tokens/razorpaySignature'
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
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'rzp_cc_verify',
      userId: user.id,
      ipLimit: 20,
      userLimit: 10,
      windowSeconds: 60,
    })
    if (limited) return limited

    const body = await req.json().catch(() => ({}))
    const orderId = typeof body?.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : ''
    const paymentId = typeof body?.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : ''
    const signature = typeof body?.razorpay_signature === 'string' ? body.razorpay_signature.trim() : ''

    if (!orderId || !paymentId || !signature) {
      return NextResponse.json(
        { ok: false, error: 'Incomplete Razorpay payment confirmation payload.' },
        { status: 400 }
      )
    }

    const { keyId, keySecret } = getRazorpayCredentials()
    if (!verifyRazorpayHmacSignature(orderId, paymentId, signature, keySecret)) {
      return NextResponse.json(
        { ok: false, error: 'Razorpay payment signature verification failed.' },
        { status: 400 }
      )
    }

    const admin = createAdminClient()
    const email = user.email.trim().toLowerCase()
    const { data: orderRow, error: orderErr } = await admin
      .from('waitlist_orders')
      .select('order_id, user_id, email, product_type, plan, final_amount_paise, status')
      .eq('order_id', orderId)
      .maybeSingle()

    if (
      orderErr ||
      !orderRow ||
      orderRow.product_type !== 'crash_course' ||
      (orderRow.user_id && orderRow.user_id !== user.id && orderRow.email !== email) ||
      (!orderRow.user_id && orderRow.email !== email)
    ) {
      return NextResponse.json(
        { ok: false, error: 'Crash Course order not found for this authenticated account.' },
        { status: 404 }
      )
    }

    const authHeader = razorpayBasicAuthHeader(keyId, keySecret)
    const paymentRes = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      { headers: { Authorization: authHeader } }
    )

    if (!paymentRes.ok) {
      return NextResponse.json(
        { ok: false, error: 'Could not verify payment status with Razorpay yet. Please retry.' },
        { status: 502 }
      )
    }

    let paymentEntity = await paymentRes.json()

    if (
      paymentEntity?.status === 'authorized' &&
      paymentEntity?.order_id === orderId &&
      Number(paymentEntity?.amount) === Number(orderRow.final_amount_paise)
    ) {
      const capRes = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/capture`,
        {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: orderRow.final_amount_paise,
            currency: 'INR',
          }),
        }
      )
      if (capRes.ok) {
        paymentEntity = await capRes.json()
      }
    }

    if (
      paymentEntity?.id !== paymentId ||
      paymentEntity?.order_id !== orderId ||
      paymentEntity?.status !== 'captured' ||
      paymentEntity?.captured !== true ||
      Number(paymentEntity?.amount) !== Number(orderRow.final_amount_paise) ||
      paymentEntity?.currency !== 'INR'
    ) {
      return NextResponse.json(
        { ok: false, error: 'Payment is not captured for the expected amount yet.' },
        { status: 409 }
      )
    }

    const { data: rpcData, error: rpcErr } = await admin.rpc('complete_waitlist_payment', {
      p_order_id: orderId,
      p_payment_id: paymentId,
      p_signature: signature,
    })

    if (rpcErr || !rpcData?.ok) {
      console.error('[Crash Course Verify] complete_waitlist_payment failed:', rpcErr?.message, rpcData)
      return NextResponse.json(
        { ok: false, error: 'Payment captured, but activating Crash Course failed. Please contact support.' },
        { status: 500 }
      )
    }

    invalidateWaitlistEntitlementCache(email)
    invalidateUserProfileCache(user.id)

    return NextResponse.json({
      ok: true,
      alreadyPaid: Boolean(rpcData.already_paid),
      plan: rpcData.plan || orderRow.plan,
      tokensGranted: Number(rpcData.tokens_granted ?? 20),
      orderId,
      paymentId,
    })
  } catch (err: any) {
    console.error('[Crash Course Verify] Unexpected error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: 'Unable to verify payment right now.' },
      { status: 500 }
    )
  }
}

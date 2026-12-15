import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { invalidateUserProfileCache } from '@/lib/cache/dataCache'
import { verifyRazorpayHmacSignature } from '@/lib/tokens/razorpaySignature'
import { getRazorpayCredentials, razorpayBasicAuthHeader } from '@/lib/tokens/serverTokenWallet'
import { sendTokenReceiptEmail } from '@/lib/tokens/sendTokenReceiptEmail'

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
      routeKey: 'rzp_tokens_verify',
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
      .select('order_id, user_id, email, product_type, token_pack_id, final_amount_paise, status')
      .eq('order_id', orderId)
      .maybeSingle()

    if (
      orderErr ||
      !orderRow ||
      orderRow.product_type !== 'token_pack' ||
      (orderRow.user_id && orderRow.user_id !== user.id && orderRow.email !== email) ||
      (!orderRow.user_id && orderRow.email !== email)
    ) {
      return NextResponse.json(
        { ok: false, error: 'Token order not found for this authenticated account.' },
        { status: 404 }
      )
    }

    // Verify captured status directly with Razorpay Payments API (same safety model as waitlist-checkout)
    const authHeader = razorpayBasicAuthHeader(keyId, keySecret)
    const paymentRes = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      { headers: { Authorization: authHeader } }
    )

    if (!paymentRes.ok) {
      console.error('[Razorpay Verify] Payment lookup failed:', paymentRes.status)
      return NextResponse.json(
        { ok: false, error: 'Could not verify payment status with Razorpay yet. Please retry.' },
        { status: 502 }
      )
    }

    let paymentEntity = await paymentRes.json()

    // Capture automatically if Razorpay left payment in authorized state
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

    const { data: rpcData, error: rpcErr } = await admin.rpc('complete_dashboard_token_order', {
      p_order_id: orderId,
      p_payment_id: paymentId,
      p_signature: signature,
      p_user_id: user.id,
    })

    if (rpcErr || !rpcData?.ok) {
      console.error('[Razorpay Verify] complete_dashboard_token_order failed:', rpcErr?.message, rpcData)
      return NextResponse.json(
        { ok: false, error: 'Payment captured, but crediting tokens failed. Please refresh or contact support.' },
        { status: 500 }
      )
    }

    invalidateUserProfileCache(user.id)

    const newBalance = Number(rpcData.balance ?? 0)
    const tokensGranted = Number(rpcData.tokens_granted ?? 0)
    const packId = rpcData.pack_id || orderRow.token_pack_id

    if (!rpcData.already_paid) {
      void sendTokenReceiptEmail({
        toEmail: email,
        studentName: (user.user_metadata?.full_name as string) || null,
        packId: String(packId || ''),
        tokensGranted,
        newBalance,
        amountPaise: Number(orderRow.final_amount_paise || 0),
        orderId,
        paymentId,
      })
    }

    return NextResponse.json({
      ok: true,
      alreadyPaid: Boolean(rpcData.already_paid),
      balance: newBalance,
      tokensGranted,
      packId,
      orderId,
      paymentId,
    })
  } catch (err: any) {
    console.error('[Razorpay Verify] Unexpected error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: 'Unable to verify payment right now.' },
      { status: 500 }
    )
  }
}

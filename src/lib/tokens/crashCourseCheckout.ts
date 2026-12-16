import { loadRazorpayScript } from './razorpayClient'

export type CrashPlanId = 'crash9' | 'crash10' | 'crash11' | 'crash12'

export interface CrashCourseCheckoutCallbacks {
  planId: CrashPlanId
  studentName?: string | null
  userEmail?: string | null
  onVerified: (result: { plan: string; tokensGranted: number; planName: string }) => void
  onError: (message: string) => void
  onCancel?: () => void
}

/**
 * Runs Crash Course Razorpay checkout directly against the signed-in user's account
 * via `/api/crash-course/create-order` and `/api/crash-course/verify-payment`.
 */
export async function executeCrashCourseRazorpayCheckout({
  planId,
  studentName,
  userEmail,
  onVerified,
  onError,
  onCancel,
}: CrashCourseCheckoutCallbacks): Promise<void> {
  try {
    const orderRes = await fetch('/api/crash-course/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId }),
    })
    const orderJson = await orderRes.json().catch(() => ({}))
    if (!orderRes.ok || !orderJson?.ok) {
      onError(orderJson?.error || 'Could not initialize Crash Course payment.')
      return
    }

    const loaded = await loadRazorpayScript()
    if (!loaded || !window.Razorpay) {
      onError('Could not load Razorpay checkout. Please check your connection and retry.')
      return
    }

    const rzp = new window.Razorpay({
      key: orderJson.keyId,
      amount: orderJson.amountPaise,
      currency: orderJson.currency || 'INR',
      name: 'Anaxly',
      description: `${orderJson.plan?.name || 'Anaxly Crash Course'} · 60-day pass`,
      order_id: orderJson.orderId,
      prefill: {
        name: studentName || undefined,
        email: userEmail || undefined,
      },
      theme: { color: '#1F3852' },
      handler: async (response) => {
        try {
          const verRes = await fetch('/api/crash-course/verify-payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(response),
          })
          const verJson = await verRes.json().catch(() => ({}))
          if (!verRes.ok || !verJson?.ok) {
            onError(verJson?.error || 'Payment verification failed. Contact support@anaxly.in if debited.')
            return
          }
          onVerified({
            plan: verJson.plan || planId,
            tokensGranted: verJson.tokensGranted ?? 20,
            planName: orderJson.plan?.name || 'Crash Course',
          })
        } catch {
          onError('Unable to confirm payment right now. Please refresh your dashboard.')
        }
      },
      modal: {
        ondismiss: () => onCancel?.(),
      },
    })

    rzp.on('payment.failed', (err) => {
      onError(err?.error?.description || 'Payment failed or was cancelled.')
    })

    rzp.open()
  } catch {
    onError('Unexpected error while opening Razorpay checkout.')
  }
}

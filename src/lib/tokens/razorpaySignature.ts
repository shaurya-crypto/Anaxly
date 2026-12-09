import crypto from 'crypto'

/**
 * Computes and compares the Razorpay HMAC-SHA256 payment signature using timing-safe comparison.
 * Expected payload format per Razorpay docs: `${orderId}|${paymentId}`.
 */
export function verifyRazorpayHmacSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  const cleanOrderId = String(orderId || '').trim()
  const cleanPaymentId = String(paymentId || '').trim()
  const cleanSignature = String(signature || '').trim()
  const cleanSecret = String(secret || '').trim()

  if (!cleanOrderId || !cleanPaymentId || !cleanSignature || !cleanSecret) {
    return false
  }

  const expectedHex = crypto
    .createHmac('sha256', cleanSecret)
    .update(`${cleanOrderId}|${cleanPaymentId}`)
    .digest('hex')

  const expectedBuf = Buffer.from(expectedHex, 'hex')
  const actualBuf = Buffer.from(cleanSignature, 'hex')

  if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) {
    return false
  }

  return crypto.timingSafeEqual(expectedBuf, actualBuf)
}

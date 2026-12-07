import 'server-only'

import nodemailer from 'nodemailer'
import { getDashboardTokenPack } from '@/lib/tokens/tokenPricing'

const esc = (s: string) =>
  String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export interface TokenPurchaseReceiptInput {
  toEmail: string
  studentName?: string | null
  packId: string
  tokensGranted: number
  newBalance: number
  amountPaise: number
  orderId: string
  paymentId: string
}

/**
 * Sends a transactional token-pack receipt email from `info@anaxly.in`
 * using Brevo, Sender, or Resend if configured in server environment variables.
 * Never throws so verified payments always succeed even if email credentials are absent in dev.
 */
export async function sendTokenReceiptEmail(input: TokenPurchaseReceiptInput): Promise<boolean> {
  try {
    const brevoApiKey = (process.env.BREVO_API_KEY || '').trim()
    const brevoSmtpKey = (process.env.BREVO_SMTP_KEY || '').trim()
    const senderApiKey = (process.env.SENDER_API_KEY || '').trim()
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim()

    if (!brevoApiKey && !brevoSmtpKey && !senderApiKey && !resendApiKey) {
      console.warn('[TokenReceiptEmail] Skipped: no BREVO_SMTP_KEY, BREVO_API_KEY, SENDER_API_KEY, or RESEND_API_KEY configured.')
      return false
    }

    const pack = getDashboardTokenPack(input.packId)
    const packName = pack?.name || input.packId
    const inrAmount = `₹${Math.round(input.amountPaise / 100).toLocaleString('en-IN')}`
    const fromEmail = (process.env.TOKENS_FROM_EMAIL || 'billing@anaxly.in').trim()
    const fromName = 'Anaxly'
    const greetingName = esc(input.studentName?.trim() || input.toEmail.split('@')[0] || 'Student')
    const subject = `Receipt: +${input.tokensGranted} Anaxly Study Tokens (${packName})`

    const html = `
      <div style="font-family: Georgia, serif; background:#FAF8F3; color:#1F3852; padding:32px 20px;">
        <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #E5E0D5; border-radius:16px; padding:28px;">
          <p style="margin:0 0 8px; font-size:13px; color:#2E6347; font-family:system-ui,sans-serif; font-weight:600;">
            Anaxly Study Tokens · Payment Receipt
          </p>
          <h1 style="margin:0 0 16px; font-size:24px; line-height:1.25; color:#1F3852;">
            +${input.tokensGranted} tokens added to your account
          </h1>
          <p style="margin:0 0 20px; font-size:15px; line-height:1.6; font-family:system-ui,sans-serif; color:#334155;">
            Hi ${greetingName}, thank you for topping up your Anaxly study wallet. Your purchased tokens never expire.
          </p>
          <table style="width:100%; border-collapse:collapse; font-family:system-ui,sans-serif; font-size:14px; margin-bottom:20px;">
            <tr>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Pack</td>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600;">${esc(packName)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Tokens Credited</td>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600;">+${input.tokensGranted} tokens</td>
            </tr>
            <tr>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">New Balance</td>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600; color:#2E6347;">${input.newBalance.toLocaleString('en-IN')} tokens</td>
            </tr>
            <tr>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Amount Paid</td>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-weight:600;">${inrAmount}</td>
            </tr>
            <tr>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; color:#64748B;">Payment ID</td>
              <td style="padding:8px 0; border-bottom:1px solid #EFECE3; text-align:right; font-family:monospace; font-size:12px;">${esc(input.paymentId)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0; color:#64748B;">Order ID</td>
              <td style="padding:8px 0; text-align:right; font-family:monospace; font-size:12px;">${esc(input.orderId)}</td>
            </tr>
          </table>
          <p style="margin:0; font-size:12px; font-family:system-ui,sans-serif; color:#64748B;">
            Questions? Reply directly to <a href="mailto:billing@anaxly.in" style="color:#1F3852;">billing@anaxly.in</a>.
          </p>
        </div>
      </div>
    `

    if (brevoSmtpKey) {
      const transporter = nodemailer.createTransport({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        auth: {
          user: (process.env.BREVO_SMTP_USER || fromEmail).trim(),
          pass: brevoSmtpKey,
        },
      })
      await transporter.sendMail({
        from: `${fromName} <${fromEmail}>`,
        to: input.toEmail,
        replyTo: fromEmail,
        subject,
        html,
      })
      return true
    }

    let res: Response
    if (brevoApiKey) {
      res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoApiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: input.toEmail, name: input.studentName || input.toEmail.split('@')[0] }],
          replyTo: { name: fromName, email: fromEmail },
          subject,
          htmlContent: html,
        }),
      })
    } else if (senderApiKey) {
      res = await fetch('https://api.sender.net/v2/message/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${senderApiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          from: { name: fromName, email: fromEmail },
          to: { email: input.toEmail, name: input.studentName || input.toEmail.split('@')[0] },
          subject,
          html,
        }),
      })
    } else {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${fromName} <${fromEmail}>`,
          to: [input.toEmail],
          reply_to: fromEmail,
          subject,
          html,
        }),
      })
    }

    if (!res.ok) {
      console.warn('[TokenReceiptEmail] Provider returned non-OK status:', res.status)
      return false
    }
    return true
  } catch (err: any) {
    console.warn('[TokenReceiptEmail] Failed to send receipt:', err?.message || err)
    return false
  }
}

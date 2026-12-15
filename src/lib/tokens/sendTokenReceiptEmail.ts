import 'server-only'

import nodemailer from 'nodemailer'
import { getDashboardTokenPack } from '@/lib/tokens/tokenPricing'
import {
  renderAnaxlyDetailTable,
  renderAnaxlyEmailShell,
} from '@/lib/email/anaxlyEmailTemplate'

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

    const html = renderAnaxlyEmailShell({
      subjectTitle: subject,
      preheader: `+${input.tokensGranted} Anaxly Study Tokens credited (${inrAmount}).`,
      categoryLabel: 'Token Wallet Receipt',
      statusBadge: { label: 'Payment confirmed', tone: 'sage' },
      titleHtml: `+${input.tokensGranted} study tokens added`,
      subtitleHtml: `${esc(packName)} · ${esc(inrAmount)}`,
      greetingHtml: `Hi ${greetingName},`,
      leadHtml: 'Thank you for topping up your Anaxly study wallet. Your tokens are active immediately and never expire.',
      bodyHtml: renderAnaxlyDetailTable([
        { label: 'Token pack', value: packName },
        { label: 'Tokens credited', value: `+${input.tokensGranted} tokens`, tone: 'sage' },
        { label: 'Updated wallet balance', value: `${input.newBalance.toLocaleString('en-IN')} tokens`, tone: 'sage' },
        { label: 'Amount paid', value: inrAmount },
        { label: 'Payment ID', value: input.paymentId, monospace: true },
        { label: 'Order ID', value: input.orderId, monospace: true },
      ]),
      footerHtml: 'Questions about this transaction? Reply directly to <a href="mailto:billing@anaxly.in" style="color:#1F3852;text-decoration:underline;">billing@anaxly.in</a>.',
    })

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

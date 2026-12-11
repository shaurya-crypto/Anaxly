import 'server-only'

import nodemailer from 'nodemailer'

export interface SendEmailInput {
  to: string
  toName?: string | null
  subject: string
  html: string
  fromEmail?: string
  fromName?: string
  replyTo?: string
}

/** True when any supported mail provider is configured. */
export function isEmailConfigured(): boolean {
  return Boolean(
    (process.env.BREVO_SMTP_KEY || process.env.BREVO_API_KEY || process.env.SENDER_API_KEY || process.env.RESEND_API_KEY || '').trim()
  )
}

/**
 * Sends one transactional email through Brevo SMTP, Brevo API, Sender or Resend
 * (first one configured). Never throws; returns false if nothing was sent.
 */
export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const brevoSmtpKey = (process.env.BREVO_SMTP_KEY || '').trim()
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim()
  const senderApiKey = (process.env.SENDER_API_KEY || '').trim()
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim()
  const fromEmail = (input.fromEmail || process.env.NOTIFY_FROM_EMAIL || 'info@anaxly.in').trim()
  const fromName = input.fromName || 'Anaxly'
  const replyTo = input.replyTo || fromEmail
  const toName = input.toName || input.to.split('@')[0]

  if (!brevoSmtpKey && !brevoApiKey && !senderApiKey && !resendApiKey) {
    console.warn('[sendEmail] Skipped: no mail provider key configured.')
    return false
  }

  try {
    if (brevoSmtpKey) {
      const transporter = nodemailer.createTransport({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        auth: { user: (process.env.BREVO_SMTP_USER || fromEmail).trim(), pass: brevoSmtpKey },
      })
      await transporter.sendMail({ from: `${fromName} <${fromEmail}>`, to: input.to, replyTo, subject: input.subject, html: input.html })
      return true
    }

    let res: Response
    if (brevoApiKey) {
      res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevoApiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: input.to, name: toName }],
          replyTo: { name: fromName, email: replyTo },
          subject: input.subject,
          htmlContent: input.html,
        }),
      })
    } else if (senderApiKey) {
      res = await fetch('https://api.sender.net/v2/message/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${senderApiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          from: { name: fromName, email: fromEmail },
          to: { email: input.to, name: toName },
          subject: input.subject,
          html: input.html,
        }),
      })
    } else {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: `${fromName} <${fromEmail}>`, to: [input.to], reply_to: replyTo, subject: input.subject, html: input.html }),
      })
    }
    if (!res.ok) {
      console.warn('[sendEmail] Provider returned non-OK status:', res.status)
      return false
    }
    return true
  } catch (err: any) {
    console.warn('[sendEmail] Failed:', err?.message || err)
    return false
  }
}

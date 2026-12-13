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
    (process.env.BREVO_API_KEY || process.env.BREVO_SMTP_KEY || process.env.SENDER_API_KEY || process.env.RESEND_API_KEY || '').trim()
  )
}

/**
 * Sends one transactional email through Brevo HTTP API, Brevo SMTP fallback, Sender, or Resend.
 * Prefers HTTP APIs over SMTP on serverless runtimes and falls back automatically across configured providers.
 * Never throws; returns false if all configured transports fail.
 */
export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim()
  const brevoSmtpKey = (process.env.BREVO_SMTP_KEY || '').trim()
  const senderApiKey = (process.env.SENDER_API_KEY || '').trim()
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim()
  const fromEmail = (input.fromEmail || process.env.NOTIFY_FROM_EMAIL || 'info@anaxly.in').trim()
  const fromName = input.fromName || 'Anaxly'
  const replyTo = input.replyTo || fromEmail
  const toName = input.toName || input.to.split('@')[0]

  if (!brevoApiKey && !brevoSmtpKey && !senderApiKey && !resendApiKey) {
    console.warn('[sendEmail] Skipped: no mail provider key configured.')
    return false
  }

  if (brevoApiKey) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevoApiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: input.to, name: toName }],
          replyTo: { name: fromName, email: replyTo },
          subject: input.subject,
          htmlContent: input.html,
        }),
      })
      if (res.ok) return true
      console.warn('[sendEmail] Brevo API returned non-OK status:', res.status)
    } catch (err: any) {
      console.warn('[sendEmail] Brevo API error:', err?.message || err)
    }
  }

  if (brevoSmtpKey) {
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        connectionTimeout: 10000,
        auth: { user: (process.env.BREVO_SMTP_USER || fromEmail).trim(), pass: brevoSmtpKey },
      })
      await transporter.sendMail({
        from: `${fromName} <${fromEmail}>`,
        to: input.to,
        replyTo,
        subject: input.subject,
        html: input.html,
      })
      return true
    } catch (err: any) {
      console.warn('[sendEmail] Brevo SMTP error:', err?.message || err)
    }
  }

  if (senderApiKey) {
    try {
      const res = await fetch('https://api.sender.net/v2/message/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${senderApiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          from: { name: fromName, email: fromEmail },
          to: { email: input.to, name: toName },
          subject: input.subject,
          html: input.html,
        }),
      })
      if (res.ok) return true
      console.warn('[sendEmail] Sender API returned non-OK status:', res.status)
    } catch (err: any) {
      console.warn('[sendEmail] Sender API error:', err?.message || err)
    }
  }

  if (resendApiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          from: `${fromName} <${fromEmail}>`,
          to: [input.to],
          reply_to: replyTo,
          subject: input.subject,
          html: input.html,
        }),
      })
      if (res.ok) return true
      console.warn('[sendEmail] Resend API returned non-OK status:', res.status)
    } catch (err: any) {
      console.warn('[sendEmail] Resend API error:', err?.message || err)
    }
  }

  return false
}

/**
 * Anaxly - Classical OTP Email Template Generator
 * 
 * Invariants:
 * - Brand Name: Anaxly
 * - Palette: #FAF8F4 (canvas), #FFFFFF (card), #1F1C18 (ink primary), #555852 (ink secondary),
 *            #2E6347 (Scholar sage), #255D88 (Academic cobalt), #E5E3DB (paper border).
 * - Bulletproof table layout compatible with Outlook, Gmail, Apple Mail, and iOS/Android.
 * - Zero emojis. Pure classical academic elegance.
 * - Supports both dynamic token rendering and Go template syntax ({{ .Token }}) for Supabase Dashboard.
 */

import {
  renderAnaxlyCallout,
  renderAnaxlyEmailShell,
} from '@/lib/email/anaxlyEmailTemplate'

export interface OtpEmailOptions {
  code: string
  email?: string
  expiresMinutes?: number
  confirmationUrl?: string
}

/**
 * Generates the responsive HTML email with Anaxly classical editorial aesthetics.
 * Supports both dynamic 6-digit codes and Supabase Dashboard Go templates ({{ .Token }}).
 */
export function generateOtpEmailHtml({
  code = '{{ .Token }}',
  expiresMinutes = 10,
  confirmationUrl = '{{ .ConfirmationURL }}',
}: Partial<OtpEmailOptions> = {}): string {
  const isLiteralCode = /^\d{6}$/.test(code.trim())
  const digits = isLiteralCode ? code.trim().split('') : null

  const digitBoxesHtml = digits
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
        <tr>
          ${digits
            .map(
              (d) => `
            <td style="width:44px;height:52px;background-color:#FFFFFF;border:1.5px solid #D5D2C8;border-radius:10px;text-align:center;vertical-align:middle;padding:0 4px;">
              <span style="font-family:-apple-system,BlinkMacSystemFont,'SF Mono',Monaco,Menlo,'Courier New',monospace;font-size:27px;font-weight:700;color:#1F3852;line-height:52px;display:inline-block;">
                ${d}
              </span>
            </td>`
            )
            .join('<td style="width:7px;"></td>')}
        </tr>
      </table>`
    : `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
        <tr>
          <td style="background-color:#FFFFFF;border:1.5px solid #D5D2C8;border-radius:10px;padding:14px 28px;text-align:center;">
            <span style="font-family:-apple-system,BlinkMacSystemFont,'SF Mono',Monaco,Menlo,'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:10px;color:#1F3852;display:inline-block;padding-left:10px;">
              ${code}
            </span>
          </td>
        </tr>
      </table>`

  const codePanelHtml = `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#FAF8F4;border:1px solid #E5E0D5;border-radius:12px;margin:0 0 18px 0;">
      <tr>
        <td align="center" style="padding:24px 16px;">
          <div style="font-size:12px;font-weight:600;color:#64748B;margin-bottom:14px;">
            Single-use security code
          </div>
          ${digitBoxesHtml}
          <div style="margin-top:14px;">
            <span style="display:inline-block;background-color:#F0F7F3;border:1px solid #C9E2D2;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:500;color:#2E6347;">
              Valid for ${expiresMinutes} minutes
            </span>
          </div>
        </td>
      </tr>
    </table>
    ${renderAnaxlyCallout({
      tone: 'neutral',
      label: 'Security notice',
      bodyHtml:
        'If you did not request this verification code, you can safely ignore this message. Never share this code with anyone.',
    })}`

  return renderAnaxlyEmailShell({
    subjectTitle: 'Your Anaxly verification code',
    preheader: `Your single-use 6-digit verification code for Anaxly. Valid for ${expiresMinutes} minutes.`,
    categoryLabel: 'Account Security',
    titleHtml: 'Your verification code',
    subtitleHtml: 'Enter the six-digit code below to confirm your email and continue.',
    bodyHtml: codePanelHtml,
    cta:
      confirmationUrl && confirmationUrl !== '{{ .ConfirmationURL }}'
        ? { label: 'Sign in directly', href: confirmationUrl }
        : null,
    footerHtml: 'Sent automatically for account verification. Please do not reply to this security message.',
    maxWidthPx: 540,
  })
}

/**
 * Returns the exact production HTML ready to be pasted into the Supabase Dashboard
 * under Authentication -> Email Templates -> "Magic Link" or "Send OTP".
 */
export function getSupabaseOtpEmailTemplateHtml(): string {
  return generateOtpEmailHtml({
    code: '{{ .Token }}',
    email: '{{ .Email }}',
    expiresMinutes: 10,
    confirmationUrl: '{{ .ConfirmationURL }}',
  })
}

/**
 * Returns the recommended email subject for Supabase email settings
 */
export function getSupabaseOtpEmailSubject(): string {
  return '{{ .Token }} is your Anaxly verification code'
}

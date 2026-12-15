/**
 * Shared editorial HTML email shell for Anaxly transactional mail.
 * Table-based for Outlook/Gmail/Apple Mail compatibility; warm paper palette (#FAF8F4 / #FFFFFF)
 * paired with Prussian ink (#1F3852), Academic cobalt (#255D88), and Scholar sage (#2E6347).
 */

export function escapeEmailHtml(s: string | number | null | undefined): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

export interface EmailKpiMetric {
  label: string
  value: string
  hint?: string
  tone?: 'neutral' | 'sage' | 'amber' | 'crimson'
}

export interface EmailDetailRow {
  label: string
  value: string
  tone?: 'neutral' | 'sage' | 'amber' | 'crimson'
  monospace?: boolean
}

const TONE_HEX: Record<'neutral' | 'sage' | 'amber' | 'crimson', { text: string; bg: string; border: string }> = {
  neutral: { text: '#1F3852', bg: '#F7F5EF', border: '#E5E0D5' },
  sage: { text: '#2E6347', bg: '#F0F7F3', border: '#C9E2D2' },
  amber: { text: '#9A5B13', bg: '#FEF7EC', border: '#F3DAB3' },
  crimson: { text: '#9F2D2D', bg: '#FDF2F2', border: '#F2CACA' },
}

export function renderAnaxlyKpiStrip(metrics: EmailKpiMetric[]): string {
  if (!metrics.length) return ''
  const colPct = Math.floor(100 / metrics.length)
  return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#FAF8F4;border:1px solid #E5E0D5;border-radius:12px;margin:0 0 22px 0;border-collapse:separate;">
      <tr>
        ${metrics
          .map((m, i) => {
            const palette = TONE_HEX[m.tone || 'neutral']
            const borderRight = i < metrics.length - 1 ? 'border-right:1px solid #E5E0D5;' : ''
            return `
            <td width="${colPct}%" align="center" valign="top" style="padding:14px 8px;${borderRight}">
              <div style="font-size:11px;line-height:15px;color:#64748B;margin-bottom:4px;">${escapeEmailHtml(m.label)}</div>
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:21px;font-weight:700;line-height:26px;color:${palette.text};">${escapeEmailHtml(m.value)}</div>
              ${m.hint ? `<div style="font-size:11px;line-height:15px;color:${m.tone === 'sage' || m.tone === 'crimson' ? palette.text : '#64748B'};margin-top:3px;">${escapeEmailHtml(m.hint)}</div>` : ''}
            </td>`
          })
          .join('')}
      </tr>
    </table>`
}

export function renderAnaxlyDetailTable(rows: EmailDetailRow[]): string {
  if (!rows.length) return ''
  return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #EAE6DC;border-radius:12px;background-color:#FAF9F5;margin:0 0 22px 0;border-collapse:separate;">
      ${rows
        .map((r, i) => {
          const palette = TONE_HEX[r.tone || 'neutral']
          const borderBottom = i < rows.length - 1 ? 'border-bottom:1px solid #ECE8DF;' : ''
          const valueFont = r.monospace
            ? "font-family:'SF Mono',Monaco,Menlo,'Courier New',monospace;font-size:12px;"
            : 'font-size:13px;font-weight:600;'
          return `
          <tr>
            <td style="padding:11px 16px;${borderBottom}font-size:13px;line-height:18px;color:#64748B;text-align:left;">
              ${escapeEmailHtml(r.label)}
            </td>
            <td style="padding:11px 16px;${borderBottom}${valueFont}line-height:18px;color:${palette.text};text-align:right;">
              ${escapeEmailHtml(r.value)}
            </td>
          </tr>`
        })
        .join('')}
    </table>`
}

export function renderAnaxlySectionHeading(title: string): string {
  return `
    <h2 style="margin:22px 0 8px 0;font-family:Georgia,'Times New Roman',serif;font-size:16px;font-weight:700;line-height:22px;color:#1F3852;border-bottom:1px solid #EFECE3;padding-bottom:6px;">
      ${escapeEmailHtml(title)}
    </h2>`
}

export function renderAnaxlyCallout(opts: {
  tone?: 'neutral' | 'sage' | 'amber' | 'crimson'
  label: string
  bodyHtml: string
  subtextHtml?: string
}): string {
  const palette = TONE_HEX[opts.tone || 'neutral']
  return `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:${palette.bg};border:1px solid ${palette.border};border-left:3px solid ${palette.text};border-radius:10px;margin:10px 0 14px 0;border-collapse:separate;">
      <tr>
        <td style="padding:13px 15px;">
          <div style="font-size:12px;font-weight:700;line-height:17px;color:${palette.text};margin-bottom:4px;">
            ${escapeEmailHtml(opts.label)}
          </div>
          <div style="font-size:13px;line-height:20px;color:#334155;">
            ${opts.bodyHtml}
          </div>
          ${opts.subtextHtml ? `<div style="font-size:12px;line-height:18px;color:#64748B;margin-top:6px;">${opts.subtextHtml}</div>` : ''}
        </td>
      </tr>
    </table>`
}

export function renderAnaxlyEmailShell(opts: {
  subjectTitle: string
  preheader: string
  categoryLabel: string
  titleHtml: string
  subtitleHtml?: string
  statusBadge?: { label: string; tone?: 'neutral' | 'sage' | 'amber' | 'crimson' } | null
  greetingHtml?: string
  leadHtml?: string
  bodyHtml: string
  cta?: { label: string; href: string } | null
  footerHtml: string
  maxWidthPx?: number
}): string {
  const maxW = opts.maxWidthPx || 580
  const badge = opts.statusBadge
    ? (() => {
        const p = TONE_HEX[opts.statusBadge!.tone || 'neutral']
        return `<span style="display:inline-block;background-color:${p.bg};border:1px solid ${p.border};color:${p.text};font-size:12px;font-weight:600;line-height:16px;padding:4px 11px;border-radius:999px;margin-bottom:10px;">${escapeEmailHtml(opts.statusBadge!.label)}</span>`
      })()
    : ''

  const ctaHtml = opts.cta
    ? `
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:22px 0 8px 0;">
        <tr>
          <td align="left">
            <a href="${opts.cta.href}" target="_blank" style="display:inline-block;background-color:#1F3852;color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:600;line-height:18px;text-decoration:none;padding:11px 22px;border-radius:10px;">
              ${escapeEmailHtml(opts.cta.label)}
            </a>
          </td>
        </tr>
      </table>`
    : ''

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${escapeEmailHtml(opts.subjectTitle)}</title>
  <!--[if mso]>
  <xml>
    <o:OfficeDocumentSettings>
      <o:AllowPNG/>
      <o:PixelsPerInch>96</o:PixelsPerInch>
    </o:OfficeDocumentSettings>
  </xml>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: #FAF8F4; }
    @media screen and (max-width: 600px) {
      .email-wrap { padding: 20px 12px 28px 12px !important; }
      .email-card { padding: 24px 20px 22px 20px !important; border-radius: 12px !important; }
      .email-h1 { font-size: 22px !important; line-height: 29px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#FAF8F4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F3852;-webkit-font-smoothing:antialiased;">
  <div style="display:none;font-size:1px;color:#FAF8F4;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;">
    ${escapeEmailHtml(opts.preheader)}
  </div>
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#FAF8F4;">
    <tr>
      <td align="center" class="email-wrap" style="padding:36px 16px 44px 16px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:${maxW}px;margin:0 auto;">
          <tr>
            <td style="padding:0 4px 16px 4px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="left" style="font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:700;color:#1F3852;letter-spacing:-0.01em;">
                    <img src="https://app.anaxly.in/anaxly-logo.png" width="26" height="26" alt="Anaxly" style="display:inline-block;vertical-align:middle;border-radius:7px;margin-right:8px;" />
                    <span style="vertical-align:middle;">Anaxly</span>
                  </td>
                  <td align="right" style="font-size:12px;font-weight:500;color:#64748B;">
                    ${escapeEmailHtml(opts.categoryLabel)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="email-card" style="background-color:#FFFFFF;border:1px solid #E5E0D5;border-top:3px solid #1F3852;border-radius:16px;padding:34px 32px 30px 32px;box-shadow:0 4px 20px rgba(31,56,82,0.04);">
              ${badge}
              <h1 class="email-h1" style="margin:0 0 8px 0;font-family:Georgia,'Times New Roman',serif;font-size:25px;font-weight:400;line-height:33px;color:#1F3852;letter-spacing:-0.015em;">
                ${opts.titleHtml}
              </h1>
              ${opts.subtitleHtml ? `<p style="margin:0 0 18px 0;font-size:13px;line-height:20px;color:#64748B;">${opts.subtitleHtml}</p>` : ''}
              ${opts.greetingHtml ? `<p style="margin:14px 0 8px 0;font-size:15px;line-height:24px;font-weight:600;color:#1F3852;">${opts.greetingHtml}</p>` : ''}
              ${opts.leadHtml ? `<p style="margin:0 0 20px 0;font-size:14px;line-height:23px;color:#374151;">${opts.leadHtml}</p>` : ''}
              ${opts.bodyHtml}
              ${ctaHtml}
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top:26px;border-top:1px solid #EFECE3;">
                <tr>
                  <td style="padding-top:16px;font-size:12px;line-height:19px;color:#64748B;">
                    ${opts.footerHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding-top:18px;font-size:11px;line-height:17px;color:#94A3B8;">
              Anaxly · Personalized 1-on-1 Board Exam Tutor
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export const CANONICAL_MARKETING_ORIGIN = 'https://anaxly.in'

export function stripWwwOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/^(https?:\/\/)www\./i, '$1')
}

const siteUrl = stripWwwOrigin(process.env.NEXT_PUBLIC_SITE_URL || '')
const marketingUrl = stripWwwOrigin(process.env.NEXT_PUBLIC_MARKETING_URL || '')

/**
 * Resolves app URLs (/login, /onboarding, /dashboard/...) cleanly across local dev
 * and split production domains (anaxly.in landing -> app.anaxly.in app).
 */
export function toAppUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  if (
    process.env.NODE_ENV === 'production' &&
    siteUrl &&
    /^https?:\/\//i.test(siteUrl) &&
    !siteUrl.includes('localhost') &&
    !siteUrl.includes('127.0.0.1')
  ) {
    return `${siteUrl}${normalized}`
  }
  return normalized
}

export function toMarketingHomeUrl(): string {
  if (
    process.env.NODE_ENV === 'production' &&
    marketingUrl &&
    /^https?:\/\//i.test(marketingUrl) &&
    !marketingUrl.includes('localhost') &&
    !marketingUrl.includes('127.0.0.1')
  ) {
    return `${marketingUrl}/`
  }
  return '/'
}

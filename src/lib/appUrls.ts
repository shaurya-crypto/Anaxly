export const CANONICAL_MARKETING_ORIGIN = 'https://anaxly.in'

export function stripWwwOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/^(https?:\/\/)www\./i, '$1')
}

function hostnameOf(originUrl: string): string {
  try {
    return new URL(originUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

function isLocalHostname(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')
}

const siteUrl = stripWwwOrigin(process.env.NEXT_PUBLIC_SITE_URL || '')
const marketingUrl = stripWwwOrigin(process.env.NEXT_PUBLIC_MARKETING_URL || '')
const marketingHost =
  (process.env.NEXT_PUBLIC_MARKETING_HOST || '').trim().toLowerCase().replace(/^www\./, '') ||
  hostnameOf(marketingUrl) ||
  'anaxly.in'
const appUrlEnv = stripWwwOrigin(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_ORIGIN || '')
const appHostEnv = (process.env.NEXT_PUBLIC_APP_HOST || '').trim().toLowerCase().replace(/^www\./, '')

/**
 * Resolves app URLs (/login, /onboarding, /dashboard/...) cleanly across local dev
 * and split production domains (anaxly.in landing -> app.anaxly.in app).
 */
export function toAppUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  if (typeof window !== 'undefined' && isLocalHostname(window.location.hostname)) {
    return normalized
  }
  if (process.env.NODE_ENV !== 'production') {
    return normalized
  }
  if (appUrlEnv && /^https?:\/\//i.test(appUrlEnv) && !isLocalHostname(hostnameOf(appUrlEnv))) {
    return `${appUrlEnv}${normalized}`
  }
  if (siteUrl && /^https?:\/\//i.test(siteUrl)) {
    const siteHost = hostnameOf(siteUrl)
    if (!isLocalHostname(siteHost) && siteHost !== marketingHost) {
      return `${siteUrl}${normalized}`
    }
  }
  if (appHostEnv && !isLocalHostname(appHostEnv)) {
    return `https://${appHostEnv}${normalized}`
  }
  return normalized
}

export function toMarketingHomeUrl(): string {
  if (typeof window !== 'undefined' && isLocalHostname(window.location.hostname)) {
    return '/'
  }
  if (
    process.env.NODE_ENV === 'production' &&
    marketingUrl &&
    /^https?:\/\//i.test(marketingUrl) &&
    !isLocalHostname(hostnameOf(marketingUrl))
  ) {
    return `${marketingUrl}/`
  }
  return '/'
}

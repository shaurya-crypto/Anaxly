export const DEFAULT_ASSET_CDN_URL = 'https://cdn.anaxly.in'

const ASSET_CDN_BASE = (process.env.NEXT_PUBLIC_ASSET_CDN_URL || DEFAULT_ASSET_CDN_URL)
  .trim()
  .replace(/\/+$/, '')

/**
 * Resolves a public/ static asset path unconditionally to the Cloudflare R2 CDN
 * (`https://cdn.anaxly.in` by default, or `NEXT_PUBLIC_ASSET_CDN_URL` if overridden).
 */
export function cdnAssetUrl(localPath: string): string {
  if (/^https?:\/\//i.test(localPath)) return localPath
  const clean = localPath.startsWith('/') ? localPath : `/${localPath}`
  return `${ASSET_CDN_BASE}${clean}`
}

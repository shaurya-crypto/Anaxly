const ASSET_CDN_BASE = (process.env.NEXT_PUBLIC_ASSET_CDN_URL || '').trim().replace(/\/+$/, '')

/**
 * Resolves a public/ static asset path to the Cloudflare R2 CDN in production
 * while falling back to the local same-origin public/ path during local dev.
 */
export function cdnAssetUrl(localPath: string): string {
  const clean = localPath.startsWith('/') ? localPath : `/${localPath}`
  return ASSET_CDN_BASE ? `${ASSET_CDN_BASE}${clean}` : clean
}

import type { Metadata } from 'next'
import { canonicalFor, findRoute } from './seo/routes'

// Page title, description and canonical URL from the old site's route table.
export function metaFor(path: string): Metadata {
  const r = findRoute(path)
  return {
    title: r.title,
    description: r.description,
    alternates: { canonical: canonicalFor(r) },
    robots: r.noindex ? { index: false, follow: true } : undefined,
    openGraph: { title: r.title, description: r.description, url: canonicalFor(r), siteName: 'Anaxly', type: 'website' },
  }
}

export function jsonLdFor(path: string): object[] {
  return findRoute(path).jsonLd ?? []
}

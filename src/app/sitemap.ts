import type { MetadataRoute } from 'next'
import { ROUTES, SITE } from '@/site/seo/routes'

function routePriority(path: string): number {
  if (path === '/') return 1.0
  if (path === '/crash-course' || path === '/pricing' || path === '/how-it-works') return 0.9
  if (path.startsWith('/crash-course/') || path.startsWith('/cbse-board-exam')) return 0.85
  if (path === '/about' || path === '/careers') return 0.6
  return 0.4
}

function routeFrequency(path: string): MetadataRoute.Sitemap[number]['changeFrequency'] {
  if (path === '/' || path.startsWith('/crash-course') || path === '/pricing' || path.startsWith('/cbse-board-exam') || path === '/how-it-works') {
    return 'weekly'
  }
  return 'monthly'
}

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date()
  return ROUTES.filter((r) => !r.noindex).map((r) => ({
    url: `${SITE}${r.path === '/' ? '' : r.path}`,
    lastModified,
    changeFrequency: routeFrequency(r.path),
    priority: routePriority(r.path),
  }))
}

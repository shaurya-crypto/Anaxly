import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/dashboard/', '/admin/', '/auth/'],
    },
    host: 'https://anaxly.in',
    sitemap: 'https://anaxly.in/sitemap.xml',
  }
}

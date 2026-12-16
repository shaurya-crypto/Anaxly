import type { MetadataRoute } from 'next'

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date()
  return [
    {
      url: 'https://anaxly.in',
      lastModified,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: 'https://anaxly.in/privacy',
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: 'https://anaxly.in/terms',
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
  ]
}

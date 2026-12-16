import { jsonLdFor } from './meta'

export function JsonLd({ path }: { path: string }) {
  const items = jsonLdFor(path)
  if (!items.length) return null
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(items.length === 1 ? items[0] : items).replace(/</g, '\\u003c') }}
    />
  )
}

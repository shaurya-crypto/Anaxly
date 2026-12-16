import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import About from '@/site/pages/About'

export const metadata = metaFor('/about')

export default function Page() {
  return (
    <>
      <JsonLd path="/about" />
      <Suspense fallback={null}><About /></Suspense>
    </>
  )
}

import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import HowItWorks from '@/site/pages/HowItWorks'

export const metadata = metaFor('/how-it-works')

export default function Page() {
  return (
    <>
      <JsonLd path="/how-it-works" />
      <Suspense fallback={null}><HowItWorks /></Suspense>
    </>
  )
}

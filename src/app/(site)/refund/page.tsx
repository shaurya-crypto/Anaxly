import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { Refund } from '@/site/pages/Legal'

export const metadata = metaFor('/refund')

export default function Page() {
  return (
    <>
      <JsonLd path="/refund" />
      <Suspense fallback={null}><Refund /></Suspense>
    </>
  )
}

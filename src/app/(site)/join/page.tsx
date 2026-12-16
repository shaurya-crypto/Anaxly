import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import Join from '@/site/pages/Join'

export const metadata = metaFor('/join')

export default function Page() {
  return (
    <>
      <JsonLd path="/join" />
      <Suspense fallback={null}><Join /></Suspense>
    </>
  )
}

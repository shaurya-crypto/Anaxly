import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import Careers from '@/site/pages/Careers'

export const metadata = metaFor('/careers')

export default function Page() {
  return (
    <>
      <JsonLd path="/careers" />
      <Suspense fallback={null}><Careers /></Suspense>
    </>
  )
}

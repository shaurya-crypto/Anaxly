import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { Cookies } from '@/site/pages/Legal'

export const metadata = metaFor('/cookies')

export default function Page() {
  return (
    <>
      <JsonLd path="/cookies" />
      <Suspense fallback={null}><Cookies /></Suspense>
    </>
  )
}

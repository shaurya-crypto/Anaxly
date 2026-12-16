import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { MarkingScheme } from '@/site/pages/BoardExam'

export const metadata = metaFor('/cbse-board-exam/marking-scheme')

export default function Page() {
  return (
    <>
      <JsonLd path="/cbse-board-exam/marking-scheme" />
      <Suspense fallback={null}><MarkingScheme /></Suspense>
    </>
  )
}

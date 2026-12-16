import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { RevisionPlan } from '@/site/pages/BoardExam'

export const metadata = metaFor('/cbse-board-exam/revision-plan')

export default function Page() {
  return (
    <>
      <JsonLd path="/cbse-board-exam/revision-plan" />
      <Suspense fallback={null}><RevisionPlan /></Suspense>
    </>
  )
}

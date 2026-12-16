import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import { BoardExamHub } from '@/site/pages/BoardExam'

export const metadata = metaFor('/cbse-board-exam')

export default function Page() {
  return (
    <>
      <JsonLd path="/cbse-board-exam" />
      <Suspense fallback={null}><BoardExamHub /></Suspense>
    </>
  )
}

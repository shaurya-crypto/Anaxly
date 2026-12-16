import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import CrashCourse from '@/site/pages/CrashCourse'

export const metadata = metaFor('/crash-course')

export default function Page() {
  return (
    <>
      <JsonLd path="/crash-course" />
      <Suspense fallback={null}><CrashCourse /></Suspense>
    </>
  )
}

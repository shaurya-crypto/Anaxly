import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import CrashCourse from '@/site/pages/CrashCourse'

export const metadata = metaFor('/crash-course/class-11')

export default function Page() {
  return (
    <>
      <JsonLd path="/crash-course/class-11" />
      <Suspense fallback={null}><CrashCourse forClass={11} /></Suspense>
    </>
  )
}

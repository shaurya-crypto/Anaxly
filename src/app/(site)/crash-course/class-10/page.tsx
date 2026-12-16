import { Suspense } from 'react'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'
import CrashCourse from '@/site/pages/CrashCourse'

export const metadata = metaFor('/crash-course/class-10')

export default function Page() {
  return (
    <>
      <JsonLd path="/crash-course/class-10" />
      <Suspense fallback={null}><CrashCourse forClass={10} /></Suspense>
    </>
  )
}

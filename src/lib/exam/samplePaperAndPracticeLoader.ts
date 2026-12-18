import fs from 'node:fs'
import path from 'node:path'
import { GoogleGenAI } from '@google/genai'
import { createAdminClient } from '@/utils/supabase/admin'
import { buildChapterKey } from '@/lib/localPdfFinder'
import { FILES_API_REFRESH_MS } from '@/lib/gemini/ncertPdfCache'
import type { WeekTestChapterSpec } from '@/lib/schedule/crashCourseSchedule'

export interface SamplePaperPdfContext {
  registryKey: string
  filename: string
  subjectFolder: string
  fileUri: string
}

export interface AnaxlyPracticeItem {
  subject: string
  chapter: string
  source: 'anaxly_bank' | 'crash_course_practice' | 'crash_course_blitz'
  type?: string
  marks?: number
  question: string
}

// CDN fallback paths for sample papers when serverless bundle excludes public/sample-papers
const SAMPLE_PAPER_CDN_MANIFEST: Record<string, Array<{ subjectFolder: string; filename: string; relPath: string }>> = {
  '9': [
    {
      subjectFolder: 'maths',
      filename: '9_Math CLASS IX EM.pdf',
      relPath: 'sample-papers/9/maths/mid_26-27/9_Math CLASS IX EM.pdf',
    },
    {
      subjectFolder: 'science',
      filename: '9_SCIENCE class IX.pdf',
      relPath: 'sample-papers/9/science/mid_26-27/9_SCIENCE class IX.pdf',
    },
  ],
}

function normalizeSubjectFolder(subject: string): string {
  const s = (subject || '').toLowerCase()
  if (s.includes('math')) return 'maths'
  if (s.includes('science')) return 'science'
  if (s.includes('phys')) return 'physics'
  if (s.includes('chem')) return 'chemistry'
  if (s.includes('bio')) return 'biology'
  if (s.includes('account')) return 'accountancy'
  if (s.includes('business')) return 'business_studies'
  if (s.includes('econ')) return 'economics'
  return s.replace(/[^a-z0-9]+/g, '_')
}

function walkPdfs(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkPdfs(full))
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) out.push(full)
  }
  return out.sort()
}

function discoverSamplePaperFiles(classLevel: string, subjects: string[]): Array<{
  subjectFolder: string
  filename: string
  localPath: string | null
  relPath: string
}> {
  const clsNum = classLevel.replace(/\D/g, '') || '9'
  const wantedFolders = new Set(subjects.map(normalizeSubjectFolder))
  const found: Array<{ subjectFolder: string; filename: string; localPath: string | null; relPath: string }> = []
  const seenRel = new Set<string>()

  const classRoot = path.join(process.cwd(), 'public', 'sample-papers', clsNum)
  const publicDir = path.join(process.cwd(), 'public')

  if (fs.existsSync(classRoot)) {
    for (const dirEntry of fs.readdirSync(classRoot, { withFileTypes: true })) {
      if (!dirEntry.isDirectory()) continue
      const folder = dirEntry.name.toLowerCase()
      const matches =
        wantedFolders.has(folder) ||
        (folder === 'maths' && wantedFolders.has('mathematics')) ||
        (folder === 'science' &&
          (wantedFolders.has('science') ||
            wantedFolders.has('physics') ||
            wantedFolders.has('chemistry') ||
            wantedFolders.has('biology')))
      if (!matches) continue

      for (const absPath of walkPdfs(path.join(classRoot, dirEntry.name))) {
        const relPath = path.relative(publicDir, absPath).split(path.sep).join('/')
        if (seenRel.has(relPath)) continue
        seenRel.add(relPath)
        found.push({
          subjectFolder: folder,
          filename: path.basename(absPath),
          localPath: absPath,
          relPath,
        })
      }
    }
  }

  // Fallback to CDN manifest if local files aren't bundled
  const manifest = SAMPLE_PAPER_CDN_MANIFEST[clsNum] || []
  for (const m of manifest) {
    if (!wantedFolders.has(m.subjectFolder) || seenRel.has(m.relPath)) continue
    seenRel.add(m.relPath)
    found.push({
      subjectFolder: m.subjectFolder,
      filename: m.filename,
      localPath: null,
      relPath: m.relPath,
    })
  }

  return found
}

async function loadSamplePdfBuffer(item: { localPath: string | null; relPath: string }): Promise<Buffer | null> {
  if (item.localPath && fs.existsSync(item.localPath)) {
    try {
      return fs.readFileSync(item.localPath)
    } catch {}
  }
  const cdnBase = (process.env.NEXT_PUBLIC_ASSET_CDN_URL || 'https://cdn.anaxly.in').replace(/\/+$/, '')
  const encodedRel = item.relPath.split('/').map(encodeURIComponent).join('/')
  try {
    const res = await fetch(`${cdnBase}/${encodedRel}`, { signal: AbortSignal.timeout(20000) })
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (res.ok && !ct.includes('text/html')) {
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > 2048) return buf
    }
  } catch {}
  return null
}

/**
 * Ensures matching Official Sample Paper PDFs from public/sample-papers/<class>/<subject>/
 * are uploaded ONCE to Gemini Files API (cached 46h in cbse_chapter_pdf_registry)
 * and returned as reusable fileUris.
 */
export async function getOrCreateSamplePaperPdfContexts(params: {
  ai: GoogleGenAI
  classLevel: string
  subjects: string[]
}): Promise<SamplePaperPdfContext[]> {
  const candidates = discoverSamplePaperFiles(params.classLevel, params.subjects).slice(0, 2)
  if (candidates.length === 0) return []

  const admin = createAdminClient()
  const now = Date.now()
  const out: SamplePaperPdfContext[] = []

  for (const cand of candidates) {
    const safeSlug = cand.relPath.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90)
    const registryKey = `sample_pdf__${safeSlug}`

    const { data: existing } = await admin
      .from('cbse_chapter_pdf_registry')
      .select('file_uri, uploaded_at')
      .eq('chapter_key', registryKey)
      .maybeSingle()

    const uploadedMs = existing?.uploaded_at ? new Date(existing.uploaded_at).getTime() : 0
    if (existing?.file_uri && uploadedMs && now - uploadedMs < FILES_API_REFRESH_MS) {
      out.push({
        registryKey,
        filename: cand.filename,
        subjectFolder: cand.subjectFolder,
        fileUri: existing.file_uri,
      })
      continue
    }

    const buf = await loadSamplePdfBuffer(cand)
    if (!buf) continue

    try {
      const uploaded = await params.ai.files.upload({
        file: new Blob([new Uint8Array(buf)], { type: 'application/pdf' }),
        config: {
          mimeType: 'application/pdf',
          displayName: `Sample Paper - ${params.classLevel} ${cand.subjectFolder} - ${cand.filename}`.slice(0, 120),
        },
      })

      let fileUri = uploaded.uri || null
      if (uploaded.name) {
        for (let i = 0; i < 6; i++) {
          const info = await params.ai.files.get({ name: uploaded.name }).catch(() => null)
          if (!info || info.state !== 'PROCESSING') {
            if (info?.uri) fileUri = info.uri
            break
          }
          await new Promise((r) => setTimeout(r, 800))
        }
      }

      if (fileUri) {
        await admin.from('cbse_chapter_pdf_registry').upsert(
          {
            chapter_key: registryKey,
            class_level: params.classLevel,
            subject: cand.subjectFolder,
            chapter_title: `Official Sample Paper (${cand.filename})`,
            local_pdf_path: `/${cand.relPath}`,
            file_uri: fileUri,
            gemini_file_name: uploaded.name || null,
            uploaded_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'chapter_key' }
        )

        out.push({
          registryKey,
          filename: cand.filename,
          subjectFolder: cand.subjectFolder,
          fileUri,
        })
      }
    } catch (err: any) {
      console.warn(`[SamplePaperPdf] Failed uploading ${cand.filename}:`, err?.message || err)
    }
  }

  return out
}

function subjectAliases(subject: string): string[] {
  const s = (subject || '').toLowerCase()
  if (s.includes('math')) return ['math']
  if (s.includes('science')) return ['science']
  if (s.includes('phys')) return ['phys', 'phy']
  if (s.includes('chem')) return ['chem']
  if (s.includes('bio')) return ['bio']
  if (s.includes('account')) return ['account']
  if (s.includes('business')) return ['business']
  if (s.includes('econ') || s.includes('stat')) return ['econ', 'eco', 'stat']
  return [s.replace(/[^a-z0-9]+/g, '')]
}

function readCrashCoursePracticeItems(classLevel: string, chapters: WeekTestChapterSpec[]): AnaxlyPracticeItem[] {
  const clsNum = classLevel.replace(/\D/g, '') || '9'
  const ccRoot = path.join(process.cwd(), 'public', 'crash_course', clsNum)
  if (!fs.existsSync(ccRoot)) return []

  const subDirs = fs
    .readdirSync(ccRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)

  const items: AnaxlyPracticeItem[] = []
  const byDir = new Map<string, any[]>()

  for (const ch of chapters) {
    const aliases = subjectAliases(ch.subject)
    const matchingDirs = subDirs.filter((d) => {
      const lower = d.toLowerCase()
      return aliases.some((a) => lower.includes(a))
    })

    const candidates: any[] = []
    for (const dirName of matchingDirs) {
      const dir = path.join(ccRoot, dirName)
      if (!byDir.has(dir)) {
        const parsedChapters: any[] = []
        for (const f of fs.readdirSync(dir)) {
          if (!f.endsWith('.json')) continue
          try {
            const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
            const list = Array.isArray(raw?.chapters) ? raw.chapters : raw?.chapter_title ? [raw] : []
            parsedChapters.push(...list)
          } catch {}
        }
        byDir.set(dir, parsedChapters)
      }
      candidates.push(...(byDir.get(dir) || []))
    }
    const labelClean = ch.chapterLabel.replace(/^ch\.?\s*\d+\s*[:.-]?\s*/i, '').toLowerCase().trim()
    const matched =
      candidates.find((c) => Number(c?.chapter_number) === ch.chapterNumber) ||
      candidates.find((c) => String(c?.chapter_title || '').toLowerCase().includes(labelClean.slice(0, 18)))
    if (!matched) continue

    const meta = matched.crash_course_meta || {}
    if (Array.isArray(meta.exam_blitz_questions)) {
      for (const b of meta.exam_blitz_questions) {
        if (b?.question) {
          items.push({
            subject: ch.subject,
            chapter: ch.chapterLabel,
            source: 'crash_course_blitz',
            question: String(b.question).trim(),
          })
        }
      }
    }

    if (Array.isArray(matched.modules)) {
      for (const mod of matched.modules) {
        if (Array.isArray(mod?.concept_questions)) {
          for (const cqGroup of mod.concept_questions) {
            const qs = Array.isArray(cqGroup?.questions) ? cqGroup.questions : []
            for (const q of qs) {
              const qText = String(q?.question || '').trim()
              if (!qText) continue
              // Prioritize practice/competency/proof/numerical problems
              if (q?.source === 'practice' || q?.type === 'competency' || q?.type === 'proof' || q?.type === 'numerical') {
                items.push({
                  subject: ch.subject,
                  chapter: ch.chapterLabel,
                  source: 'crash_course_practice',
                  type: q?.type,
                  question: qText,
                })
              }
            }
          }
        }
        if (Array.isArray(mod?.worked_examples)) {
          for (const ex of mod.worked_examples) {
            if (ex?.source === 'practice' && ex?.problem) {
              items.push({
                subject: ch.subject,
                chapter: ch.chapterLabel,
                source: 'crash_course_practice',
                question: String(ex.problem).trim(),
              })
            }
          }
        }
      }
    }
  }

  return items
}

/**
 * Loads Anaxly's curated + DB-stored practice questions across covered chapters
 * so weekly tests & mocks pull MOST questions from Anaxly practice sets while keeping prompts lean.
 */
export async function loadAnaxlyPracticeSetPool(params: {
  classLevel: string
  chapters: WeekTestChapterSpec[]
  maxItems?: number
}): Promise<AnaxlyPracticeItem[]> {
  const maxItems = params.maxItems ?? 30
  const pool: AnaxlyPracticeItem[] = []

  // 1. Anaxly saved Practice Paper / Quick Practice items from chapter_question_bank
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const admin = createAdminClient()
    const clsNum = params.classLevel.replace(/\D/g, '') || '9'
    const exactKeys = params.chapters.map((c) => buildChapterKey(params.classLevel, c.subject, c.chapterLabel))
    const cleanedKeys = params.chapters.map((c) =>
      buildChapterKey(params.classLevel, c.subject, c.chapterLabel.replace(/^ch\.?\s*\d+\s*[:.-]?\s*/i, ''))
    )
    const keys = Array.from(new Set([...exactKeys, ...cleanedKeys]))

    let { data: bankRows } = await admin
      .from('chapter_question_bank')
      .select('subject, chapter_title, question_type, marks, question_text, difficulty')
      .in('chapter_key', keys)
      .order('created_at', { ascending: false })
      .limit(45)

    // Fallback broader match if chapter_label formatting differed slightly
    if (!bankRows || bankRows.length === 0) {
      const subjs = Array.from(new Set(params.chapters.map((c) => c.subject)))
      const { data: broaderRows } = await admin
        .from('chapter_question_bank')
        .select('subject, chapter_title, question_type, marks, question_text, difficulty')
        .ilike('class_level', `%${clsNum}%`)
        .in('subject', subjs)
        .order('created_at', { ascending: false })
        .limit(35)
      bankRows = broaderRows || []
    }

    for (const r of bankRows || []) {
      if (!r?.question_text) continue
      pool.push({
        subject: String(r.subject || ''),
        chapter: String(r.chapter_title || ''),
        source: 'anaxly_bank',
        type: r.question_type || undefined,
        marks: Number(r.marks) || undefined,
        question: String(r.question_text).trim(),
      })
    }
    } catch (err) {
      console.warn('[PracticePool] chapter_question_bank lookup skipped:', err)
    }
  }

  // 2. Anaxly Crash Course JSON practice sets (exam_blitz_questions + practice concept/worked items)
  pool.push(...readCrashCoursePracticeItems(params.classLevel, params.chapters))

  // Deduplicate & balance round-robin by chapter so every covered chapter gets fair representation
  const seenQ = new Set<string>()
  const buckets = new Map<string, AnaxlyPracticeItem[]>()
  for (const item of pool) {
    const norm = item.question.toLowerCase().replace(/\s+/g, ' ').slice(0, 90)
    if (!norm || seenQ.has(norm)) continue
    seenQ.add(norm)
    const bucketKey = `${item.subject}::${item.chapter}`.toLowerCase()
    const list = buckets.get(bucketKey) || []
    list.push(item)
    buckets.set(bucketKey, list)
  }

  const balanced: AnaxlyPracticeItem[] = []
  const queueLists = Array.from(buckets.values())
  let round = 0
  while (balanced.length < maxItems) {
    let addedInRound = false
    for (const list of queueLists) {
      if (round < list.length) {
        balanced.push(list[round])
        addedInRound = true
        if (balanced.length >= maxItems) break
      }
    }
    if (!addedInRound) break
    round++
  }

  return balanced
}

export function formatAnaxlyPracticePoolForPrompt(items: AnaxlyPracticeItem[]): string {
  if (!items || items.length === 0) return ''
  const lines = items.map((item, idx) => {
    const meta = [item.subject, item.type, item.marks ? `${item.marks}m` : ''].filter(Boolean).join('·')
    return `${idx + 1}. [${meta}] ${item.question.replace(/\s+/g, ' ').slice(0, 220)}`
  })
  return `ANAXLY PRACTICE SET BANK (PRIORITY REQUIREMENT — source/adapt MOST (>=60-70%) exam questions directly from this Anaxly practice set while upgrading presentation to match the attached Sample Paper PDF's Moderate-to-Hard board format):\n${lines.join('\n')}`
}

import { NextRequest, NextResponse } from 'next/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import {
  extractPdfStem,
  findBestTextbookPage,
  loadTextbookPagesDocument,
} from '@/lib/textbookPagesStore'
import { resolveBookForChapter, resolveTargetPageForLesson } from '@/lib/textbookResolver'
import { hybridRetrieveTextbookChunks } from '@/lib/rag/textbookRag'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  try {
    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'textbook_content',
      ipLimit: 45,
      windowSeconds: 60,
    })
    if (limited) return limited

    const sp = req.nextUrl.searchParams
    const fileParam = sp.get('file') || sp.get('url') || ''
    const pageParam = sp.get('page')
    const queryParam = (sp.get('query') || '').trim()
    const windowParam = Math.max(0, Math.min(2, parseInt(sp.get('window') || '1', 10) || 1))
    const allParam = sp.get('all') === '1' || sp.get('all') === 'true'
    const classLevel = sp.get('classLevel') || undefined
    const subject = sp.get('subject') || undefined
    const chapterNumber = sp.get('chapterNumber') ? parseInt(sp.get('chapterNumber')!, 10) : undefined

    let resolvedPdf = fileParam
    if (!resolvedPdf && classLevel && subject && chapterNumber) {
      const book = resolveBookForChapter({
        classLevel,
        category: subject,
        chapterOrderIndex: chapterNumber,
      })
      if (book?.pdfUrl) {
        resolvedPdf = book.pdfUrl
      }
    }

    const stem = extractPdfStem(resolvedPdf)
    const doc = stem ? loadTextbookPagesDocument(stem) : null

    if (doc) {
      if (allParam) {
        return NextResponse.json({
          source: 'static_textbook_pages',
          file: doc.file,
          totalPages: doc.totalPages,
          pages: doc.pages,
        })
      }

      if (queryParam) {
        const match = findBestTextbookPage(doc.pages, queryParam, { window: windowParam })
        if (match) {
          return NextResponse.json({
            source: 'static_textbook_pages',
            file: doc.file,
            totalPages: doc.totalPages,
            bestPage: match.bestPage,
            score: match.score,
            matchedReason: match.matchedReason,
            excerptPages: match.excerptPages,
          })
        }
      }

      const targetPageNum = Math.max(1, Math.min(doc.totalPages, parseInt(pageParam || '1', 10) || 1))
      const start = Math.max(0, targetPageNum - 1 - windowParam)
      const end = Math.min(doc.pages.length, targetPageNum + windowParam)

      return NextResponse.json({
        source: 'static_textbook_pages',
        file: doc.file,
        totalPages: doc.totalPages,
        bestPage: targetPageNum,
        excerptPages: doc.pages.slice(start, end),
      })
    }

    // Fallback: textbookPageMap + RAG chunks if static JSON is absent
    const fallbackPage = resolveTargetPageForLesson({
      content: queryParam || undefined,
      classLevel,
      subject,
      chapterNumber,
      pdfPath: resolvedPdf || undefined,
      totalPages: Math.max(1, parseInt(sp.get('totalPages') || '40', 10) || 40),
      allowApproximatePage: false,
    }) || (parseInt(pageParam || '1', 10) || 1)

    const ragChunks =
      classLevel && subject && queryParam
        ? await hybridRetrieveTextbookChunks({
            query: queryParam,
            classLevel,
            subject,
            chapterNumber,
            limit: 4,
          }).catch(() => [])
        : []

    return NextResponse.json({
      source: 'rag_fallback',
      file: stem ? `${stem}.pdf` : resolvedPdf,
      totalPages: 0,
      bestPage: fallbackPage,
      excerptPages: ragChunks.map((c, idx) => ({
        page: c.pageNumber || fallbackPage || idx + 1,
        text: `${c.sectionTitle}\n${c.content}`,
      })),
    })
  } catch (err: any) {
    console.error('[/api/textbook/content] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to read textbook content' },
      { status: 500 }
    )
  }
}

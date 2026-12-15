import { createHash } from 'crypto'
import { NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { createClient } from '@/utils/supabase/server'
import { enforceApiRateLimit } from '@/lib/rateLimit'
import { checkAndRecordPayloadAbuse } from '@/lib/abuseAndSessionLimits'
import { resilientGenerateContent, resilientJsonParse } from '@/lib/geminiResilientGenerate'
import { TOOL_TOKEN_COSTS } from '@/lib/tokens/tokenPricing'
import { chargeUserTokens, ensureAndGetUserWallet } from '@/lib/tokens/serverTokenWallet'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
    }

    const limited = await enforceApiRateLimit({
      req,
      routeKey: 'sketch_ocr',
      userId: user.id,
      ipLimit: 30,
      userLimit: 15,
      windowSeconds: 60,
      errorMessage: 'Too many sketch scans. Please wait a moment.',
    })
    if (limited) return limited

    const body = await req.json().catch(() => ({}))
    const imageDataUrl = typeof body?.imageDataUrl === 'string' ? body.imageDataUrl.trim() : ''
    const problemText = typeof body?.problemText === 'string' ? body.problemText.trim() : ''

    const abuseGuard = await checkAndRecordPayloadAbuse({
      userId: user.id,
      text: problemText,
      source: 'sketch-pad',
    })
    if (!abuseGuard.allowed) {
      return NextResponse.json(
        { ok: false, error: abuseGuard.message, code: abuseGuard.reason },
        { status: abuseGuard.status }
      )
    }
    const subject = typeof body?.subject === 'string' ? body.subject.trim() : 'Mathematics'
    const paper = typeof body?.paper === 'string' ? body.paper.trim() : 'grid'
    const artifactId = String(body?.artifactId || 'sketch')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 48)
    const strokeCount = Math.max(0, Math.floor(Number(body?.strokeCount) || 0))

    if (!imageDataUrl && !problemText) {
      return NextResponse.json(
        { ok: false, error: 'Draw on the sketch pad or type a question before launching.' },
        { status: 400 }
      )
    }

    // If there are no canvas strokes and only typed text, return typed analysis at 0 vision token cost
    if (!imageDataUrl || strokeCount === 0) {
      const wallet = await ensureAndGetUserWallet(user)
      return NextResponse.json({
        ok: true,
        analysis: {
          problemStatement: problemText,
          equationsAndGiven: problemText ? [problemText] : [],
          diagramDescription: 'Student typed question without canvas strokes.',
          detectedTopic: problemText.slice(0, 48) || 'Sketch Pad Problem',
          subjectGuess: subject,
        },
        tokensCharged: 0,
        tokenBalance: wallet.balance,
      })
    }

    const visionCost = TOOL_TOKEN_COSTS['sketch-pad'].sketchVisionTokens ?? 1
    const wallet = await ensureAndGetUserWallet(user)
    if (wallet.balance < visionCost) {
      return NextResponse.json(
        {
          ok: false,
          code: 'INSUFFICIENT_TOKENS',
          error: `Reading your handwritten sketch needs ${visionCost} token (balance: ${wallet.balance}). Top up your tokens to continue.`,
          requiredTokens: visionCost,
          tokenBalance: wallet.balance,
        },
        { status: 402 }
      )
    }

    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
    if (!match) {
      return NextResponse.json({ ok: false, error: 'Invalid sketch image format.' }, { status: 400 })
    }

    const mimeType = match[1]
    const base64Data = match[2]

    const apiKey = (process.env.GEMINI_API_KEY || '').trim()
    if (!apiKey) {
      return NextResponse.json({ ok: false, error: 'Vision model key missing.' }, { status: 500 })
    }

    const ai = new GoogleGenAI({ apiKey })
    const prompt = `You are a board-exam teacher inspecting a Class 9–12 student's digital Sketch Pad canvas (paper: ${paper}, declared subject: ${subject}).
${problemText ? `Student also typed this note alongside the sketch: "${problemText}"\n` : ''}Carefully read EVERY handwritten word, digit, variable, equation, geometric point label (A, B, C, O, theta, angle marks, lengths), coordinate axis value, vector arrow, circuit symbol, ray diagram, or biological sketch visible in the image.

Return ONLY valid JSON:
{
  "problemStatement": "Exact, complete transcription of any handwritten question, equation, or task shown on the canvas (merged cleanly with any typed note)",
  "equationsAndGiven": ["list each written equation, given value, coordinate, angle, or dimension cleanly in Unicode math"],
  "diagramDescription": "Detailed spatial description of every drawn figure, triangle, circle, graph curve, arrow, or setup and how labels connect",
  "detectedTopic": "Short 3-6 word academic topic title (e.g. Distance Formula Triangle Proof or Mirror Ray Diagram)",
  "subjectGuess": "Mathematics or Science"
}`

    const { text } = await resilientGenerateContent(ai, {
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: prompt },
          ],
        },
      ],
      preferredModels: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
      config: {
        responseMimeType: 'application/json',
        maxOutputTokens: 2048,
        temperature: 0.1,
      },
      timeoutMs: 22_000,
      maxRounds: 1,
      label: 'SketchPadVisionOCR',
    })

    const parsed = resilientJsonParse<any>(text, 'SketchPadVisionOCR')
    const analysis = {
      problemStatement: String(parsed?.problemStatement || problemText || 'Handwritten sketch problem').trim(),
      equationsAndGiven: Array.isArray(parsed?.equationsAndGiven)
        ? parsed.equationsAndGiven.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [],
      diagramDescription: String(parsed?.diagramDescription || '').trim(),
      detectedTopic: String(parsed?.detectedTopic || problemText || 'Visual Sketch Problem').trim().slice(0, 72),
      subjectGuess: String(parsed?.subjectGuess || subject).trim(),
    }

    const charge = await chargeUserTokens({
      user,
      amount: visionCost,
      // Keyed on the image itself: same sketch re-analysed is free, any change is charged.
      idempotencyKey: `sketch_vision:${user.id}:${artifactId}:${strokeCount}:${createHash('sha256').update(imageDataUrl || problemText).digest('hex').slice(0, 32)}`,
      metadata: {
        reason: 'sketch_vision',
        toolSlug: 'sketch-pad',
        artifactId,
        strokeCount,
      },
    })

    if (!charge.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: charge.insufficient ? 'Not enough tokens to analyse this sketch.' : 'Could not charge tokens. Please try again.',
          insufficientTokens: Boolean(charge.insufficient),
          tokenBalance: charge.balance,
        },
        { status: charge.insufficient ? 402 : 503 }
      )
    }

    return NextResponse.json({
      ok: true,
      analysis,
      tokensCharged: charge.charged,
      tokenBalance: charge.balance,
    })
  } catch (err: any) {
    console.warn('[Sketch Analyze API] Error:', err?.message || err)
    return NextResponse.json(
      { ok: false, error: err?.message || 'Unable to analyze sketch right now.' },
      { status: 500 }
    )
  }
}

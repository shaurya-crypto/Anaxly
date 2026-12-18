/**
 * Client-only Mermaid.js v11 pure-SVG diagram renderer & legacy flowchart adapter.
 * Ensures htmlLabels=false and useMaxWidth=false + pixel width/height normalization
 * so Excalidraw and HTML canvas rasterization never break on <foreignObject> or width="100%".
 */

const MERMAID_HEADER_RE =
  /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|mindmap|timeline|sankey-beta|block-beta|xychart-beta|architecture-beta|packet-beta|kanban)\b/i

let mermaidInitialized = false

export function quoteMermaidLabel(label: string): string {
  const clean = String(label || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/"/g, "'")
    .replace(/[<>]/g, (ch) => (ch === '<' ? '‹' : '›'))
    .replace(/\s+/g, ' ')
    .trim()
  return `"${clean || 'Step'}"`
}

export function isMermaidSyntax(input: string): boolean {
  if (!input || !input.trim()) return false
  const lines = input
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'))
  if (lines.length === 0) return false
  return MERMAID_HEADER_RE.test(lines[0])
}

export function detectMermaidDiagramKind(code: string): string {
  const lines = code
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'))
  const first = (lines[0] || 'flowchart').split(/\s+/)[0]
  return first || 'flowchart'
}

/**
 * Quotes unquoted bracketed/braced/parenthesized node labels on a Mermaid flowchart/graph line
 * without splitting on inner parentheses such as `A[Start at Origin O (0, 0)]` or `(x, y)`.
 */
function sanitizeMermaidFlowLine(rawLine: string): string {
  const trimmed = rawLine.trim()
  if (!trimmed || /^(?:%%|flowchart\b|graph\b|subgraph\b|end\b|classDef\b|class\b|style\b|linkStyle\b|click\b)/i.test(trimmed)) {
    return rawLine
  }

  // Convert Mermaid `-- "text" -->` or `-- text -->` into canonical `-->|"text"|`
  let line = rawLine
    .replace(/\s+--\s+"([^"]*)"\s+-->\s*/g, (_, lbl) => ` -->|${quoteMermaidLabel(lbl)}| `)
    .replace(/\s+--\s+([^->\n][^>\n]*?)\s+-->\s*/g, (_, lbl) => ` -->|${quoteMermaidLabel(lbl)}| `)
    .replace(/-->\|([^|"\n][^|\n]*?)\|/g, (_, lbl) => `-->|${quoteMermaidLabel(lbl)}|`)
    .replace(/-\.->\|([^|"\n][^|\n]*?)\|/g, (_, lbl) => `-.->|${quoteMermaidLabel(lbl)}|`)
    .replace(/==>\|([^|"\n][^|\n]*?)\|/g, (_, lbl) => `==>|${quoteMermaidLabel(lbl)}|`)

  // Scan character-by-character to quote unquoted `id[...]` or `id{...}` or `id((...))` node definitions
  let out = ''
  let i = 0
  let inDoubleQuote = false
  while (i < line.length) {
    const ch = line[i]
    if (ch === '"' && line[i - 1] !== '\\') {
      inDoubleQuote = !inDoubleQuote
      out += ch
      i++
      continue
    }
    if (!inDoubleQuote && /[A-Za-z0-9_]/.test(ch)) {
      let idEnd = i
      while (idEnd < line.length && /[A-Za-z0-9_-]/.test(line[idEnd])) idEnd++
      let wsEnd = idEnd
      while (wsEnd < line.length && line[wsEnd] === ' ') wsEnd++
      const openCh = line[wsEnd]
      const closeCh = openCh === '[' ? ']' : openCh === '{' ? '}' : ''
      if (closeCh) {
        // Handle double brackets `[[` or `{{` or `([` cleanly
        const isDouble = line[wsEnd + 1] === openCh
        const opener = isDouble ? openCh + openCh : openCh
        const closer = isDouble ? closeCh + closeCh : closeCh
        const bodyStart = wsEnd + opener.length
        let depth = 1
        let j = bodyStart
        let bodyInQuote = false
        while (j < line.length && depth > 0) {
          const c = line[j]
          if (c === '"' && line[j - 1] !== '\\') bodyInQuote = !bodyInQuote
          else if (!bodyInQuote) {
            if (c === openCh) depth++
            else if (c === closeCh) depth--
          }
          j++
        }
        if (depth === 0) {
          let rawBody = line.slice(bodyStart, j - 1).trim()
          if (isDouble && rawBody.endsWith(closeCh)) {
            rawBody = rawBody.slice(0, -1).trim()
          }
          const idPart = line.slice(i, idEnd)
          if (rawBody.startsWith('"') && rawBody.endsWith('"')) {
            out += `${idPart}${opener}${rawBody}${closer}`
          } else {
            out += `${idPart}${opener}${quoteMermaidLabel(rawBody)}${closer}`
          }
          i = j
          continue
        }
      }
    }
    out += ch
    i++
  }
  return out
}

/**
 * Converts either native Mermaid syntax or legacy whiteboard pipe/arrow syntax
 * ("Root -> A | B; A -> C" / "cycle: A -> B -> A") into valid Mermaid v11 syntax.
 */
export function normalizeToMermaidSyntax(raw: string): { code: string; diagramKind: string } {
  let stripped = String(raw || '')
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/\\n/g, '\n')
    .trim()

  if (!stripped) {
    return { code: 'flowchart TD\n  n0["Concept Overview"]', diagramKind: 'flowchart' }
  }

  // If the AI emitted `A[...] --> B[...]` without the `flowchart TD` header, prepend it so Mermaid parses natively!
  if (!isMermaidSyntax(stripped) && /(?:-->|-.->|==>)/.test(stripped) && /[A-Za-z0-9_]+\s*[\[\(\{]/.test(stripped)) {
    stripped = `flowchart TD\n  ${stripped}`
  }

  if (isMermaidSyntax(stripped)) {
    // Heal any mangled Unicode arrows or missing newline after flowchart/graph direction
    stripped = stripped
      .replace(/-+\s*→\s*/g, '--> ')
      .replace(/=\s*→\s*/g, '==> ')
      .replace(/-\.\s*→\s*/g, '-.-> ')
      .replace(/^((?:flowchart|graph)\s+(?:TD|TB|BT|RL|LR))[ \t]+(?=\S)/im, '$1\n  ')

    const kind = detectMermaidDiagramKind(stripped)
    if (/^(?:flowchart|graph)$/i.test(kind)) {
      stripped = stripped
        .split(/\r?\n/)
        .map((l) => sanitizeMermaidFlowLine(l))
        .join('\n')
    }
    return { code: stripped, diagramKind: kind }
  }

  const isCycle =
    stripped.toLowerCase().startsWith('cycle:') ||
    stripped.toLowerCase().includes('[cycle]')
  const cleanText = stripped
    .replace(/^cycle:\s*/i, '')
    .replace(/\[cycle\]/gi, '')
    .trim()

  const statements = cleanText
    .split(/;|\n/)
    .map((s) => s.trim())
    .filter(Boolean)

  const nodeIds = new Map<string, string>()
  const hasBranches = cleanText.includes('|')
  const flowDirection = !isCycle && !hasBranches && statements.length <= 4 ? 'LR' : 'TD'
  const lines: string[] = [`flowchart ${flowDirection}`]
  const declared = new Set<string>()
  let counter = 0
  let firstNodeId: string | null = null
  let lastNodeId: string | null = null
  let hasBackEdge = false

  const getOrCreateId = (rawLabel: string): string => {
    const label = rawLabel.trim()
    const key = label.toLowerCase()
    const existing = nodeIds.get(key)
    if (existing) return existing
    const id = `n${counter++}`
    nodeIds.set(key, id)
    if (!firstNodeId) firstNodeId = id
    return id
  }

  const declareNode = (id: string, label: string) => {
    if (declared.has(id)) return
    declared.add(id)
    lines.push(`  ${id}[${quoteMermaidLabel(label)}]`)
  }

  for (const stmt of statements) {
    const parts = stmt
      .split(/\s*(?:-->|->|=>|→|⇒)\s*/)
      .map((s) => s.trim())
      .filter(Boolean)

    if (parts.length === 1) {
      const id = getOrCreateId(parts[0])
      declareNode(id, parts[0])
      lastNodeId = id
      continue
    }

    for (let i = 0; i < parts.length - 1; i++) {
      const parents = parts[i].split('|').map((p) => p.trim()).filter(Boolean)
      const children = parts[i + 1].split('|').map((c) => c.trim()).filter(Boolean)

      for (const pLabel of parents) {
        const pId = getOrCreateId(pLabel)
        declareNode(pId, pLabel)
        for (const cLabel of children) {
          const cId = getOrCreateId(cLabel)
          declareNode(cId, cLabel)
          if (cId === firstNodeId && i > 0) hasBackEdge = true
          lines.push(`  ${pId} --> ${cId}`)
          lastNodeId = cId
        }
      }
    }
  }

  if (isCycle && firstNodeId && lastNodeId && firstNodeId !== lastNodeId && !hasBackEdge) {
    lines.push(`  ${lastNodeId} -. "repeats cycle" .-> ${firstNodeId}`)
  }

  // Ultra-long single chain (>= 7 nodes): keep clean TD layout with distinct start/end styling
  if (firstNodeId && declared.size >= 2) {
    lines.push(`  style ${firstNodeId} fill:#1F3852,color:#FFFFFF,stroke:#1F3852,stroke-width:2px`)
  }
  if (lastNodeId && lastNodeId !== firstNodeId) {
    lines.push(`  style ${lastNodeId} fill:#EDF5F0,color:#0F172A,stroke:#2E6347,stroke-width:2px`)
  }

  return { code: lines.join('\n'), diagramKind: 'flowchart' }
}

export interface StudioFlowNode {
  id: string
  label: string
  detail?: string
  role?: string
}

export interface StudioFlowEdge {
  from: string
  to: string
  label?: string
}

/**
 * Converts structured chapter flowchart nodes/edges into styled Mermaid v11 flowchart syntax
 * with zero label truncation, supporting progressive reveal by passing visibleCount.
 */
export function nodesEdgesToMermaid(
  nodes: StudioFlowNode[],
  edges: StudioFlowEdge[],
  visibleCount?: number
): string {
  const limit = typeof visibleCount === 'number' ? Math.max(1, visibleCount) : nodes.length
  const activeNodes = nodes.slice(0, limit)
  const activeIds = new Set(activeNodes.map((n) => n.id))

  const sanitizeId = (id: string, fallbackIdx: number) =>
    String(id || `node_${fallbackIdx}`).replace(/[^a-zA-Z0-9_]/g, '_') || `node_${fallbackIdx}`

  const idMap = new Map<string, string>()
  const lines: string[] = [
    'flowchart TD',
    '  classDef focal fill:#1F3852,color:#FFFFFF,stroke:#1F3852,stroke-width:2px;',
    '  classDef outcome fill:#EDF5F0,color:#0F172A,stroke:#2E6347,stroke-width:2px;',
    '  classDef standard fill:#FFFFFF,color:#0F172A,stroke:#CBD5E1,stroke-width:1.5px;',
  ]

  // A detail shared by several nodes (e.g. the same textbook section ref) is noise, not information.
  const detailCounts = new Map<string, number>()
  for (const n of nodes) {
    const d = n.detail?.trim()
    if (d) detailCounts.set(d, (detailCounts.get(d) || 0) + 1)
  }

  activeNodes.forEach((n, idx) => {
    const safeId = sanitizeId(n.id, idx)
    idMap.set(n.id, safeId)
    const detail = n.detail?.trim()
    const fullText = detail && (detailCounts.get(detail) || 0) < 2 ? `${n.label} — ${detail}` : n.label
    const cls = n.role === 'focal' ? 'focal' : n.role === 'outcome' ? 'outcome' : 'standard'
    lines.push(`  ${safeId}[${quoteMermaidLabel(fullText)}]:::${cls}`)
  })

  for (const e of edges) {
    if (!activeIds.has(e.from) || !activeIds.has(e.to)) continue
    const fromId = idMap.get(e.from)
    const toId = idMap.get(e.to)
    if (!fromId || !toId) continue
    if (e.label?.trim()) {
      lines.push(`  ${fromId} -->|${quoteMermaidLabel(e.label)}| ${toId}`)
    } else {
      lines.push(`  ${fromId} --> ${toId}`)
    }
  }

  return lines.join('\n')
}

/**
 * Normalizes Mermaid SVG dimensions so Excalidraw & HTML5 Canvas rasterization
 * receive concrete numeric width/height instead of width="100%".
 */
export function normalizeMermaidSvgDimensions(svgMarkup: string): {
  svg: string
  width: number
  height: number
} {
  let width = 640
  let height = 360

  const vbMatch = svgMarkup.match(/viewBox\s*=\s*["']([^"']+)["']/i)
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
      width = Math.max(240, Math.round(parts[2]))
      height = Math.max(120, Math.round(parts[3]))
    }
  }

  let normalized = svgMarkup
    .replace(/\sstyle\s*=\s*["'][^"']*max-width[^"']*["']/gi, (m) =>
      m.replace(/max-width\s*:\s*[^;"']+;?/gi, '')
    )

  if (/\bwidth\s*=\s*["'][^"']*["']/i.test(normalized)) {
    normalized = normalized.replace(/(<svg\b[^>]*?)\bwidth\s*=\s*["'][^"']*["']/i, `$1width="${width}"`)
  } else {
    normalized = normalized.replace(/<svg\b/i, `<svg width="${width}"`)
  }

  if (/\bheight\s*=\s*["'][^"']*["']/i.test(normalized)) {
    normalized = normalized.replace(/(<svg\b[^>]*?)\bheight\s*=\s*["'][^"']*["']/i, `$1height="${height}"`)
  } else {
    normalized = normalized.replace(/<svg\b/i, `<svg height="${height}"`)
  }

  if (!/\bxmlns\s*=/i.test(normalized)) {
    normalized = normalized.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }

  return { svg: normalized, width, height }
}

/**
 * Renders any Mermaid diagram (flowchart, ER, mindmap, timeline, sequence, state, sankey, quadrant, etc.)
 * strictly client-side into pure SVG (<text>, zero <foreignObject>).
 */
export async function renderMermaidToSvg(rawInput: string): Promise<{
  svg: string
  width: number
  height: number
  diagramKind: string
  code: string
}> {
  if (typeof window === 'undefined') {
    throw new Error('renderMermaidToSvg can only execute in the browser')
  }

  const { code, diagramKind } = normalizeToMermaidSyntax(rawInput)
  const mermaidModule = await import('mermaid')
  const mermaid = mermaidModule.default || mermaidModule

  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      theme: 'base',
      themeVariables: {
        background: '#ffffff',
        primaryColor: '#edf5f0',
        primaryTextColor: '#0f172a',
        primaryBorderColor: '#1f3852',
        lineColor: '#1f3852',
        secondaryColor: '#f4f9f6',
        tertiaryColor: '#eef4ff',
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        fontSize: '20px',
      },
      themeCSS:
        '.label, .nodeLabel, .edgeLabel, text, tspan, .node text, .cluster-label text, text.actor, .messageText, .labelText, .loopText, .noteText, .pieTitleText, .slice { font-weight: 700 !important; font-size: 19px !important; } .edgeLabel text, .edgeLabel tspan { font-size: 16px !important; font-weight: 700 !important; }',
      flowchart: {
        useMaxWidth: false,
        curve: 'basis',
        wrappingWidth: 360,
        padding: 20,
        nodeSpacing: 44,
        rankSpacing: 52,
      },
      sequence: { useMaxWidth: false },
      class: { useMaxWidth: false },
      er: { useMaxWidth: false },
      mindmap: { useMaxWidth: false },
      timeline: { useMaxWidth: false },
      state: { useMaxWidth: false },
      pie: { useMaxWidth: false },
      quadrantChart: { useMaxWidth: false },
      xyChart: { useMaxWidth: false },
      sankey: { useMaxWidth: false },
      journey: { useMaxWidth: false },
      gantt: { useMaxWidth: false },
    })
    mermaidInitialized = true
  }

  const renderId = `mmd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const cleanMermaidErrorArtifacts = (id: string) => {
    try {
      document.getElementById(id)?.remove()
      document.getElementById(`d${id}`)?.remove()
      document.querySelectorAll('body > [id^="dmmd_"]').forEach((el) => el.remove())
    } catch {}
  }

  try {
    const { svg: rawSvg } = await mermaid.render(renderId, code)
    const { svg, width, height } = normalizeMermaidSvgDimensions(rawSvg)
    return { svg, width, height, diagramKind, code }
  } catch (err) {
    cleanMermaidErrorArtifacts(renderId)
    // Recovery pass: split semicolon statements onto lines and strip any stray unquoted parentheses/styles inside flowchart nodes
    if (/^(?:flowchart|graph)$/i.test(diagramKind)) {
      try {
        const retryId = `mmd_retry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        const healedCode = code
          .replace(/;\s*/g, '\n  ')
          .split(/\r?\n/)
          .map((l) => sanitizeMermaidFlowLine(l))
          .join('\n')
        const { svg: retrySvg } = await mermaid.render(retryId, healedCode)
        const { svg, width, height } = normalizeMermaidSvgDimensions(retrySvg)
        return { svg, width, height, diagramKind, code: healedCode }
      } catch {
        cleanMermaidErrorArtifacts(`mmd_retry`)
      }
    }
    throw err
  }
}

/**
 * Progressive step-by-step SVG reveal for Mermaid diagrams (works on any Mermaid diagram type
 * without re-compiling or thrashing layout). Pass `activeStep = null` to show the full chart.
 */
export function applyMermaidStepAnimation(
  containerEl: HTMLElement | null,
  activeStep: number | null
): number {
  if (!containerEl) return 0
  const svg = containerEl.querySelector('svg')
  if (!svg) return 0

  const rawNodes = Array.from(
    svg.querySelectorAll<SVGGraphicsElement>(
      'g.node, g.mindmap-node, g.timeline-node, g.statediagram-state, g.actor, g.classGroup, g.er.entityBox, g.section, .pieCircle, .quadrant, .node'
    )
  )
  const nodes =
    rawNodes.length > 0
      ? rawNodes
      : Array.from(svg.querySelectorAll<SVGGraphicsElement>('g[id]')).filter(
          (g) => !g.classList.contains('edgeLabels') && !g.classList.contains('edgePaths')
        )

  // Sort visually top-to-bottom then left-to-right so reveal matches reading flow
  const orderedNodes = [...nodes].sort((a, b) => {
    try {
      const ra = a.getBoundingClientRect()
      const rb = b.getBoundingClientRect()
      if (Math.abs(ra.top - rb.top) > 18) return ra.top - rb.top
      return ra.left - rb.left
    } catch {
      return 0
    }
  })

  const edges = Array.from(
    svg.querySelectorAll<SVGElement>(
      '.edgePath, .edgePaths > path, path.flowchart-link, g.edgeLabel, .edgeLabels > g, marker'
    )
  )

  if (activeStep === null || orderedNodes.length === 0) {
    for (const n of orderedNodes) {
      n.style.transition = 'opacity 280ms ease, filter 280ms ease'
      n.style.opacity = '1'
      n.style.filter = ''
    }
    for (const e of edges) {
      e.style.transition = 'opacity 280ms ease'
      e.style.opacity = '1'
    }
    return orderedNodes.length
  }

  const clamped = Math.max(1, Math.min(orderedNodes.length, activeStep))
  orderedNodes.forEach((n, idx) => {
    n.style.transition = 'opacity 340ms cubic-bezier(0.22, 1, 0.36, 1), filter 340ms ease'
    if (idx < clamped) {
      n.style.opacity = '1'
      n.style.filter =
        idx === clamped - 1 ? 'drop-shadow(0 4px 10px rgba(31, 56, 82, 0.22))' : ''
    } else {
      n.style.opacity = '0.09'
      n.style.filter = ''
    }
  })

  const edgeProgressRatio =
    orderedNodes.length > 1 ? Math.max(0, (clamped - 1) / (orderedNodes.length - 1)) : 1
  const revealedEdges = clamped >= orderedNodes.length ? edges.length : Math.round(edges.length * edgeProgressRatio)
  edges.forEach((e, idx) => {
    e.style.transition = 'opacity 320ms ease'
    e.style.opacity = idx < revealedEdges ? '1' : '0.08'
  })

  return orderedNodes.length
}

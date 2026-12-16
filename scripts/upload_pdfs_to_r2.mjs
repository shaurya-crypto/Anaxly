#!/usr/bin/env node
/**
 * Upload textbook PDFs and/or heavy static public/ assets directly to Cloudflare R2
 * using zero external dependencies (Node crypto AWS SigV4), plus optional bucket CORS setup.
 *
 * Usage:
 *   node scripts/upload_pdfs_to_r2.mjs --dry-run
 *   node scripts/upload_pdfs_to_r2.mjs --skip-existing
 *   node scripts/upload_pdfs_to_r2.mjs --scope=assets --skip-existing --configure-cors
 *   node scripts/upload_pdfs_to_r2.mjs --scope=all --skip-existing --configure-cors
 */

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local')
  if (!fs.existsSync(envPath)) return
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = val
  }
}

loadEnvLocal()

const args = process.argv.slice(2)
const DRY_RUN = args.includes('--dry-run')
const SKIP_EXISTING = args.includes('--skip-existing')
const CONFIGURE_CORS = args.includes('--configure-cors')
const SCOPE = (args.find((a) => a.startsWith('--scope='))?.split('=')[1] || 'pdfs').toLowerCase()
const classArg = args.find((a) => a.startsWith('--class='))?.split('=')[1]
const TARGET_CLASSES = classArg ? classArg.split(',').map((s) => s.trim()) : ['9', '10', '11', '12']
const CONCURRENCY = Math.max(1, Number(args.find((a) => a.startsWith('--concurrency='))?.split('=')[1] || 8))

const R2_ACCOUNT_ID = (process.env.R2_ACCOUNT_ID || '060cb3ebc96e6ba89f75a3fb9b941faf').trim()
const R2_BUCKET = (process.env.R2_BUCKET || 'anaxly').trim()
const R2_PREFIX = (process.env.R2_PREFIX || 'chapters').replace(/^\/+|\/+$/g, '')
const R2_ACCESS_KEY_ID = (process.env.R2_ACCESS_KEY_ID || '').trim()
const R2_SECRET_ACCESS_KEY = (process.env.R2_SECRET_ACCESS_KEY || '').trim()
const R2_ENDPOINT = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`

const EMPTY_SHA256 = crypto.createHash('sha256').update('').digest('hex')

const MIME_MAP = {
  '.pdf': 'application/pdf',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.html': 'text/html; charset=utf-8',
}

function getMimeType(filePath) {
  return MIME_MAP[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest()
}

function signR2Request({ method, objectKey = '', queryString = '', payloadHash, extraSignedHeaders = {}, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const region = 'auto'
  const service = 's3'
  const host = `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`

  const encodedKey = objectKey
    ? '/' +
      objectKey
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/')
    : ''
  const canonicalUri = `/${R2_BUCKET}${encodedKey}`

  const headersToSign = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...Object.fromEntries(Object.entries(extraSignedHeaders).map(([k, v]) => [k.toLowerCase(), v])),
  }
  const sortedKeys = Object.keys(headersToSign).sort()
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('')
  const signedHeaders = sortedKeys.join(';')

  const canonicalRequest = [
    method,
    canonicalUri,
    queryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n')

  const kDate = hmac(`AWS4${R2_SECRET_ACCESS_KEY}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  const reqHeaders = {
    Host: host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    ...extraSignedHeaders,
    Authorization: `AWS4-HMAC-SHA256 Credential=${R2_ACCESS_KEY_ID}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  }

  return {
    url: `${R2_ENDPOINT}${canonicalUri}${queryString ? `?${queryString}` : ''}`,
    headers: reqHeaders,
  }
}

function collectPdfItems() {
  const publicDir = path.join(process.cwd(), 'public')
  const byName = new Map()

  function walk(dir) {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
        const cleanName = entry.name.replace(/\s*\(\d+\)/g, '').toLowerCase()
        if (!byName.has(cleanName)) {
          byName.set(cleanName, {
            objectKey: `${R2_PREFIX}/${cleanName}`,
            fullPath: full,
            filename: cleanName,
            size: fs.statSync(full).size,
            contentType: 'application/pdf',
            disposition: `inline; filename="${cleanName}"`,
          })
        }
      }
    }
  }

  for (const cls of TARGET_CLASSES) {
    walk(path.join(publicDir, cls))
  }
  return [...byName.values()].sort((a, b) => a.objectKey.localeCompare(b.objectKey))
}

function collectAssetItems() {
  const publicDir = path.join(process.cwd(), 'public')
  const items = []
  const folders = ['hero-frames', 'avatars', 'landing_images', 'tool-cards', 'excalidraw-assets']

  function walk(dir) {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile()) {
        const rel = path.relative(publicDir, full).replace(/\\/g, '/')
        // Keep HTML iframe tool local same-origin; offload heavy images/fonts/GLBs/locales
        if (rel === 'tool-cards/hairline-study-bench.html') continue
        items.push({
          objectKey: rel,
          fullPath: full,
          filename: entry.name,
          size: fs.statSync(full).size,
          contentType: getMimeType(full),
          disposition: null,
        })
      }
    }
  }

  for (const folder of folders) {
    walk(path.join(publicDir, folder))
  }

  // Also include onboarding audio WAVs and root landing/brand media in public/
  const rootFiles = ['demo.mp4', 'demo-poster.jpg', 'anaxly-logo.png', 'intro-480.mp4', 'intro-720.mp4']
  if (fs.existsSync(publicDir)) {
    for (const entry of fs.readdirSync(publicDir, { withFileTypes: true })) {
      if (
        entry.isFile() &&
        (entry.name.toLowerCase().endsWith('.wav') || rootFiles.includes(entry.name))
      ) {
        const full = path.join(publicDir, entry.name)
        items.push({
          objectKey: entry.name,
          fullPath: full,
          filename: entry.name,
          size: fs.statSync(full).size,
          contentType: getMimeType(full),
          disposition: null,
        })
      }
    }
  }

  return items.sort((a, b) => a.objectKey.localeCompare(b.objectKey))
}

async function configureBucketCors() {
  const corsXml = `<CORSConfiguration>
  <CORSRule>
    <AllowedOrigin>https://app.anaxly.in</AllowedOrigin>
    <AllowedOrigin>https://anaxly.in</AllowedOrigin>
    <AllowedOrigin>http://localhost:3000</AllowedOrigin>
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedHeader>*</AllowedHeader>
    <ExposeHeader>Content-Range</ExposeHeader>
    <ExposeHeader>Content-Length</ExposeHeader>
    <ExposeHeader>Accept-Ranges</ExposeHeader>
    <MaxAgeSeconds>86400</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>`

  if (DRY_RUN) {
    console.log('[dry-run] Would configure CORS on r2://' + R2_BUCKET)
    return
  }

  const buf = Buffer.from(corsXml, 'utf8')
  const payloadHash = sha256Hex(buf)
  const contentMd5 = crypto.createHash('md5').update(buf).digest('base64')
  const signed = signR2Request({
    method: 'PUT',
    objectKey: '',
    queryString: 'cors=',
    payloadHash,
    extraSignedHeaders: {
      'Content-MD5': contentMd5,
      'Content-Type': 'application/xml',
    },
  })

  const res = await fetch(signed.url, {
    method: 'PUT',
    headers: signed.headers,
    body: buf,
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(`CORS configuration failed (${res.status}): ${txt.slice(0, 300)}`)
  }
  console.log(`Configured R2 CORS policy for bucket "${R2_BUCKET}" (anaxly.in, app.anaxly.in, localhost:3000).`)
}

async function headExistsSameSize(objectKey, expectedSize) {
  const signed = signR2Request({ method: 'HEAD', objectKey, payloadHash: EMPTY_SHA256 })
  const res = await fetch(signed.url, { method: 'HEAD', headers: signed.headers })
  if (!res.ok) return false
  const remoteSize = Number(res.headers.get('content-length') || 0)
  return remoteSize === expectedSize
}

async function uploadItem(item, index, total) {
  if (DRY_RUN) {
    console.log(`[dry-run ${index + 1}/${total}] ${item.objectKey} (${(item.size / 1024).toFixed(1)} KB, ${item.contentType})`)
    return { status: 'dry-run' }
  }

  if (SKIP_EXISTING && (await headExistsSameSize(item.objectKey, item.size))) {
    return { status: 'skipped' }
  }

  const body = fs.readFileSync(item.fullPath)
  const payloadHash = sha256Hex(body)
  const signed = signR2Request({ method: 'PUT', objectKey: item.objectKey, payloadHash })

  const extraHeaders = {
    'Content-Type': item.contentType,
    'Cache-Control': 'public, max-age=31536000, immutable',
  }
  if (item.disposition) extraHeaders['Content-Disposition'] = item.disposition

  const res = await fetch(signed.url, {
    method: 'PUT',
    headers: {
      ...signed.headers,
      ...extraHeaders,
    },
    body,
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status} for ${item.objectKey}: ${errText.slice(0, 200)}`)
  }

  return { status: 'uploaded' }
}

async function main() {
  let items = []
  if (SCOPE === 'pdfs' || SCOPE === 'all') items.push(...collectPdfItems())
  if (SCOPE === 'assets' || SCOPE === 'all') items.push(...collectAssetItems())

  const totalMb = items.reduce((s, f) => s + f.size, 0) / 1024 / 1024
  console.log(`Scope="${SCOPE}": found ${items.length} file(s) (${totalMb.toFixed(1)} MB) -> r2://${R2_BUCKET}/`)

  if (!DRY_RUN && (!R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY)) {
    console.error('Missing R2_ACCESS_KEY_ID or R2_SECRET_ACCESS_KEY in .env.local / environment.')
    process.exit(1)
  }

  if (CONFIGURE_CORS) {
    await configureBucketCors()
  }

  let cursor = 0
  let uploaded = 0
  let skipped = 0
  let failed = 0

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++
      const item = items[idx]
      try {
        const res = await uploadItem(item, idx, items.length)
        if (res.status === 'uploaded') {
          uploaded++
          if (uploaded % 25 === 0 || idx === items.length - 1 || item.size > 1024 * 1024) {
            console.log(`[uploaded ${uploaded} (${idx + 1}/${items.length})] https://cdn.anaxly.in/${item.objectKey}`)
          }
        }
        if (res.status === 'skipped') skipped++
      } catch (err) {
        failed++
        console.error(`[FAIL ${idx + 1}/${items.length}] ${item.objectKey}: ${err.message}`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, items.length)) }, () => worker()))
  console.log(`Done! Uploaded: ${uploaded}, Skipped: ${skipped}, Failed: ${failed}, Total: ${items.length}`)
  if (failed > 0) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

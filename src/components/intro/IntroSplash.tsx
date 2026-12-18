import { cdnAssetUrl } from '@/lib/cdnUrl'

// Full-screen intro video rendered strictly on `/` and only once per browser visit.
// Pre-fetches the compact clip into memory and waits until the page's startup burst
// settles (`buffered && settled`) so it never stutters or cuts off on mobile/slow links.

const INTRO_480_URL = cdnAssetUrl('/intro-480.mp4')
const INTRO_720_URL = cdnAssetUrl('/intro-720.mp4')
export const INTRO_SEEN_SESSION_KEY = 'anaxly_intro_shown_v1'

const INTRO_HTML = `
<style>
  #intro-splash { display: none; position: fixed; inset: 0; z-index: 2147483000; background: #ECECEA;
    transition: opacity .45s ease, visibility .45s ease; }
  #intro-splash.active { display: block; }
  #intro-splash.done { opacity: 0; visibility: hidden; pointer-events: none; }
  #intro-splash video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
    background: #ECECEA; }
  @media (max-aspect-ratio: 1/1) { #intro-splash video { object-fit: contain; } }
  #intro-splash button { position: absolute; right: 20px; bottom: 20px; padding: 9px 16px;
    border-radius: 999px; border: 1px solid #cbd5e1; background: rgba(255,255,255,.9); color: #1e293b;
    font: 600 13px/1 var(--font-inter), Inter, -apple-system, 'Segoe UI', sans-serif; cursor: pointer; }
  #intro-splash button:focus-visible { outline: 2px solid #1E3A5F; outline-offset: 2px; }
</style>
<div id="intro-splash" role="presentation">
  <video muted playsinline preload="none" aria-hidden="true"></video>
  <button type="button" aria-label="Skip intro video">Skip intro</button>
</div>
<script>
(function () {
  var splash = document.getElementById('intro-splash')
  if (!splash) return
  var host = splash.parentNode
  var objectUrl = null
  function clear() {
    if (objectUrl && window.URL && URL.revokeObjectURL) {
      try { URL.revokeObjectURL(objectUrl) } catch (e) {}
      objectUrl = null
    }
    if (host) host.innerHTML = ''
  }
  if (location.pathname !== '/') { clear(); return }
  var reduced = false
  try { reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) } catch (e) {}
  var seen = false
  try { seen = window.sessionStorage.getItem('${INTRO_SEEN_SESSION_KEY}') === '1' } catch (e) {}
  if (reduced || seen) { clear(); return }
  try { window.sessionStorage.setItem('${INTRO_SEEN_SESSION_KEY}', '1') } catch (e) {}
  splash.classList.add('active')
  var v = splash.querySelector('video')
  var c = navigator.connection || {}
  var slow = c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '')
  var file = Math.min(screen.width, screen.height) < 600 || slow ? '${INTRO_480_URL}' : '${INTRO_720_URL}'
  var done = false, started = false, buffered = false, settled = false
  function finish() {
    if (done) return
    done = true
    splash.classList.add('done')
    setTimeout(clear, 500)
  }
  // Play only once the clip is buffered in memory AND React startup settled, avoiding lag/stutter.
  function maybeStart() {
    if (done || started || !buffered || !settled) return
    started = true
    try { v.currentTime = 0 } catch (e) {}
    var p = v.play()
    if (p && p.catch) p.catch(function () { setTimeout(finish, 250) })
    setTimeout(finish, ((v.duration || 5) + 1.5) * 1000)
  }
  function ready() {
    buffered = true
    maybeStart()
    // Do not hold the first frame for long if the page is still busy: start within 1.2 s anyway.
    setTimeout(function () { settled = true; maybeStart() }, 1200)
  }
  function streamDirect() {
    if (done) return
    v.src = file
    v.addEventListener('canplaythrough', ready, { once: true })
    v.load()
  }
  if (window.fetch && window.URL && URL.createObjectURL) {
    fetch(file, { priority: 'high', mode: 'cors' }).then(function (r) {
      if (!r.ok) throw new Error('intro ' + r.status)
      return r.blob()
    }).then(function (b) {
      if (done) return
      objectUrl = URL.createObjectURL(b)
      v.src = objectUrl
      v.addEventListener('canplaythrough', ready, { once: true })
      v.load()
    }).catch(streamDirect)
  } else {
    streamDirect()
  }
  function onSettled() {
    var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 300) }
    idle(function () { settled = true; maybeStart() }, { timeout: 700 })
  }
  if (document.readyState !== 'loading') onSettled()
  else document.addEventListener('DOMContentLoaded', onSettled, { once: true })
  // The clip ends on black frames: fade out just before them.
  v.addEventListener('timeupdate', function () {
    if (v.duration && v.currentTime >= v.duration - 0.45) finish()
  })
  v.addEventListener('ended', finish)
  v.addEventListener('error', finish)
  splash.querySelector('button').addEventListener('click', finish)
  // Very slow connection: if it has not started after 8 s, open the site instead.
  setTimeout(function () { if (!started) finish() }, 8000)
})()
</script>
`

export function IntroSplash() {
  return <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: INTRO_HTML }} />
}

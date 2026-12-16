import { cdnAssetUrl } from '@/lib/cdnUrl'

// Full-screen intro video shown on the home page, on every screen size and every visit.
// Plain HTML plus an inline script so it starts before the React bundle loads. React never
// diffs the inner HTML, so the script can remove the splash without a hydration mismatch.

const INTRO_480_URL = cdnAssetUrl('/intro-480.mp4')
const INTRO_720_URL = cdnAssetUrl('/intro-720.mp4')

const INTRO_HTML = `
<style>
  #intro-splash { position: fixed; inset: 0; z-index: 2147483000; background: #ECECEA;
    transition: opacity .5s ease, visibility .5s ease; }
  #intro-splash.done { opacity: 0; visibility: hidden; pointer-events: none; }
  #intro-splash video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
    background: #ECECEA; }
  @media (max-aspect-ratio: 1/1) { #intro-splash video { object-fit: contain; } }
  #intro-splash button { position: absolute; right: 20px; bottom: 20px; padding: 9px 16px;
    border-radius: 999px; border: 1px solid #cbd5e1; background: rgba(255,255,255,.85); color: #334155;
    font: 600 13px/1 var(--font-inter), Inter, -apple-system, 'Segoe UI', sans-serif; cursor: pointer; }
</style>
<div id="intro-splash" role="presentation">
  <video muted playsinline preload="auto" aria-hidden="true"></video>
  <button type="button">Skip intro</button>
</div>
<script>
(function () {
  var splash = document.getElementById('intro-splash')
  if (!splash) return
  var host = splash.parentNode
  function clear() { if (host) host.innerHTML = '' }
  if (location.pathname !== '/') { clear(); return }
  var v = splash.querySelector('video')
  var c = navigator.connection || {}
  var slow = c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '')
  var file = Math.min(screen.width, screen.height) < 600 || slow ? '${INTRO_480_URL}' : '${INTRO_720_URL}'
  var done = false, started = false, buffered = false, settled = false
  function finish() {
    if (done) return
    done = true
    splash.classList.add('done')
    setTimeout(clear, 600)
  }
  // Play only once the whole clip is in memory AND the page's start-up work has settled,
  // so neither the network nor the site loading behind it can make the video stutter.
  function maybeStart() {
    if (done || started || !buffered || !settled) return
    started = true
    v.currentTime = 0
    var p = v.play()
    if (p && p.catch) p.catch(finish)
    // Once playing, allow the clip's length plus a margin, never more.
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
  // The clip is small (125-150 KB): download it whole with high priority, then play from memory.
  // If that fails (for example CORS on a preview host), fall back to streaming it directly.
  if (window.fetch && window.URL && URL.createObjectURL) {
    fetch(file, { priority: 'high', mode: 'cors' }).then(function (r) {
      if (!r.ok) throw new Error('intro ' + r.status)
      return r.blob()
    }).then(function (b) {
      if (done) return
      v.src = URL.createObjectURL(b)
      v.addEventListener('canplaythrough', ready, { once: true })
      v.load()
    }).catch(streamDirect)
  } else {
    streamDirect()
  }
  // Wait for the first quiet moment after the page's scripts have run (React start-up).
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

import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC_EXACT_PATHS = new Set([
  '/',
  '/pricing',
  '/privacy',
  '/terms',
  '/refund',
  '/cookies',
  '/about',
  '/careers',
  '/how-it-works',
])
const PUBLIC_PREFIX_PATHS = ['/crash-course', '/cbse-board-exam']

function isPublicMarketingPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true
  return PUBLIC_PREFIX_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}
// Remembers "this user finished onboarding" so the profile lookup doesn't run on
// every request. Value is the user id, so it never applies to a different account.
const ONBOARDED_COOKIE = 'anx_onboarded'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const pathname = request.nextUrl.pathname

  // Catch-all for OAuth code redirect fallback (e.g. Supabase redirecting to /?code=... instead of /auth/callback)
  const code = request.nextUrl.searchParams.get('code')
  if (code && !pathname.startsWith('/auth')) {
    const callbackUrl = new URL('/auth/callback', request.url)
    callbackUrl.search = request.nextUrl.search
    return NextResponse.redirect(callbackUrl)
  }

  const rawHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]
    .split(':')[0]
    .trim()
    .toLowerCase()
  const appHost = (process.env.NEXT_PUBLIC_APP_HOST || 'app.anaxly.in')
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
  const marketingHost = (process.env.NEXT_PUBLIC_MARKETING_HOST || 'anaxly.in')
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')

  // Redirect any www.* request permanently (301) to the apex canonical host anaxly.in
  if (rawHost === 'www.anaxly.in' || (marketingHost && rawHost === `www.${marketingHost}`)) {
    const destHost = marketingHost || 'anaxly.in'
    return NextResponse.redirect(
      new URL(`https://${destHost}${pathname}${request.nextUrl.search}`),
      301
    )
  }

  // 1. Static media & asset bypass: Never run auth or session checks on audio, video, images, or assets
  const isStaticAsset =
    pathname.startsWith('/_next') ||
    pathname.startsWith('/landing_images') ||
    pathname.startsWith('/audio') ||
    pathname.startsWith('/avatars') ||
    pathname.startsWith('/headaudio') ||
    pathname.startsWith('/templates') ||
    pathname.startsWith('/worklets') ||
    /\.(?:svg|png|jpg|jpeg|gif|webp|ico|wav|mp3|ogg|m4a|mp4|webm|woff|woff2|ttf|eot|json|css|js|mjs|glb|bin)$/i.test(pathname)

  if (isStaticAsset) {
    return supabaseResponse
  }

  const isMarketingHost = rawHost === marketingHost
  const isAppHost = rawHost === appHost

  // 2. Bypass API, Auth callbacks, and Admin routes
  if (
    pathname.startsWith('/api') || 
    pathname.startsWith('/auth') || 
    pathname.startsWith('/admin')
  ) {
    return supabaseResponse
  }

  // Split marketing landing host (anaxly.in) from app host (app.anaxly.in) in production
  if (
    isMarketingHost &&
    (pathname === '/login' || pathname.startsWith('/onboarding') || pathname.startsWith('/dashboard'))
  ) {
    return NextResponse.redirect(new URL(`https://${appHost}${pathname}${request.nextUrl.search}`))
  }

  // 2b. Public marketing pages never redirect based on auth state, so skip the
  // Supabase round trips entirely (except `/` on app.anaxly.in, which routes to login/dashboard).
  if (isPublicMarketingPath(pathname) && !(isAppHost && pathname === '/')) {
    return supabaseResponse
  }

  const authCookiesPresent = request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') || c.name.includes('-auth-token'))

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  let user: { id: string } | null = null
  if (authCookiesPresent) {
    // Fast path: verify JWT locally (<1 ms, zero Supabase HTTPS hop) unless token is expiring within 90 s
    let verifiedLocally = false
    try {
      if (typeof supabase.auth.getClaims === 'function') {
        const { data: claimsData, error: claimsErr } = await supabase.auth.getClaims()
        const claims = claimsData?.claims as Record<string, any> | undefined
        const expMs = typeof claims?.exp === 'number' ? claims.exp * 1000 : 0
        if (!claimsErr && typeof claims?.sub === 'string' && claims.sub && expMs > Date.now() + 90_000) {
          user = { id: claims.sub }
          verifiedLocally = true
        }
      }
    } catch {
      // Fall through cleanly to auth.getUser() for token refresh / validation
    }

    if (!verifiedLocally) {
      try {
        const { data, error } = await supabase.auth.getUser()
        if (error) {
          if (
            error.code === 'refresh_token_not_found' ||
            error.status === 400 ||
            error.message?.includes('Refresh Token Not Found')
          ) {
            // Clear invalid / expired auth cookies so browser immediately drops the dead session
            const authCookies = request.cookies.getAll().filter(
              (c) => c.name.startsWith('sb-') || c.name.includes('-auth-token')
            )
            authCookies.forEach((c) => {
              request.cookies.delete(c.name)
              supabaseResponse.cookies.delete(c.name)
            })
          }
        } else {
          user = data.user
        }
      } catch (err: any) {
        if (
          err?.code === 'refresh_token_not_found' ||
          err?.status === 400 ||
          err?.message?.includes('Refresh Token Not Found')
        ) {
          const authCookies = request.cookies.getAll().filter(
            (c) => c.name.startsWith('sb-') || c.name.includes('-auth-token')
          )
          authCookies.forEach((c) => {
            request.cookies.delete(c.name)
            supabaseResponse.cookies.delete(c.name)
          })
        }
        user = null
      }
    }
  }

  // 4. Bypass Server Actions from navigation redirects.
  // Next.js Server Actions (POST with 'Next-Action' header) handle their own redirects and responses.
  // A middleware redirect response on a Server Action breaks the RSC flight protocol and causes
  // the client-side "An unexpected response was received from the server" (fetchServerAction) error.
  const isServerAction = request.headers.has('next-action')
  if (isServerAction) {
    return supabaseResponse
  }

  const isLoginPage = pathname === '/login'
  const isOnboardingPage = pathname.startsWith('/onboarding')
  const isDashboardPage = pathname.startsWith('/dashboard')

  const isLandingRootOnAppHost = isAppHost && pathname === '/'

  // CASE A: User is NOT authenticated (Not logged in / hasn't signed up)
  if (!user) {
    // Block /onboarding, /dashboard, and app-host `/` for unauthenticated users -> redirect to /login
    if (isOnboardingPage || isDashboardPage || isLandingRootOnAppHost) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      return NextResponse.redirect(url)
    }

    // Public pages (landing, login, legal) are allowed
    return supabaseResponse
  }

  // CASE B: User IS authenticated -> Check onboarding completion status
  // (cached in a cookie once true; onboarding never goes from done back to not-done)
  let isOnboarded = request.cookies.get(ONBOARDED_COOKIE)?.value === user.id
  if (!isOnboarded) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('onboarding_completed')
      .eq('id', user.id)
      .maybeSingle()
    isOnboarded = Boolean(profile?.onboarding_completed)
    if (isOnboarded) {
      supabaseResponse.cookies.set(ONBOARDED_COOKIE, user.id, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24 * 30,
      })
    }
  }

  if (isOnboarded) {
    // If sign in is done & already completed onboarding:
    // Block /onboarding, /login, /dashboard, and app-host `/` -> redirect to student dashboard
    if (
      isOnboardingPage ||
      isLoginPage ||
      isLandingRootOnAppHost ||
      pathname === '/dashboard' ||
      pathname === '/dashboard/'
    ) {
      const url = request.nextUrl.clone()
      url.pathname = `/dashboard/${user.id}`
      return NextResponse.redirect(url)
    }
  } else {
    // User is logged in but hasn't completed onboarding yet:
    // Block /dashboard, /login, and app-host `/` -> redirect to /onboarding to finish setup
    if (isDashboardPage || isLoginPage || isLandingRootOnAppHost) {
      const url = request.nextUrl.clone()
      url.pathname = '/onboarding'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

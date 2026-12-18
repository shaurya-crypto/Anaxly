/** @type {import('next').NextConfig} */
const resolveOrigin = (raw, fallback = 'https://cdn.anaxly.in') => {
  try {
    return new URL(raw || fallback).origin
  } catch {
    return fallback
  }
}

const pdfCdnOrigin = resolveOrigin(process.env.PDF_CDN_BASE_URL)
const assetCdnOrigin = resolveOrigin(process.env.NEXT_PUBLIC_ASSET_CDN_URL)

const cspHeader = `
  default-src 'self';
  script-src 'self' 'unsafe-eval' 'unsafe-inline' https://checkout.razorpay.com https://va.vercel-scripts.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  img-src 'self' blob: data: https:;
  font-src 'self' data: https: https://fonts.gstatic.com;
  object-src 'self' blob: ${pdfCdnOrigin} ${assetCdnOrigin} https://*.r2.dev;
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'self';
  frame-src 'self' blob: ${pdfCdnOrigin} ${assetCdnOrigin} https://*.r2.dev https://www.youtube.com https://www.youtube-nocookie.com https://youtube.com https://api.razorpay.com https://checkout.razorpay.com;
  worker-src 'self' blob:;
  media-src 'self' blob: data: ${assetCdnOrigin};
  connect-src 'self' ${pdfCdnOrigin} ${assetCdnOrigin} https://*.r2.dev https://*.supabase.co wss://*.supabase.co https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com https://api.razorpay.com https://lumberjack.razorpay.com https://va.vercel-scripts.com;
`.replace(/\s{2,}/g, ' ').trim()

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  output: 'standalone',
  productionBrowserSourceMaps: false,
  reactStrictMode: false, // Prevents duplicate WebSocket handshakes during local development mount cycles
  images: {
    unoptimized: true,
    remotePatterns: [{ protocol: 'https', hostname: 'cdn.anaxly.in' }],
  },
  allowedDevOrigins: ['192.168.56.1', 'localhost:3000', '127.0.0.1:3000'],
  outputFileTracingExcludes: {
    '*': ['./public/**/*.pdf', './public/hero-all-keyframes.mp4', './public/hero-scroll.mp4'],
  },
  async redirects() {
    const cdnRedirects = [
      { source: '/join', destination: '/crash-course', permanent: false },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.anaxly.in' }],
        destination: 'https://anaxly.in/:path*',
        permanent: true,
      },
      { source: '/landing_images/:path*', destination: `${assetCdnOrigin}/landing_images/:path*`, permanent: true },
      { source: '/hero-frames/:path*', destination: `${assetCdnOrigin}/hero-frames/:path*`, permanent: true },
      { source: '/avatars/:path*', destination: `${assetCdnOrigin}/avatars/:path*`, permanent: true },
      { source: '/excalidraw-assets/:path*', destination: `${assetCdnOrigin}/excalidraw-assets/:path*`, permanent: true },
      { source: '/tool-cards/:slug.jpg', destination: `${assetCdnOrigin}/tool-cards/:slug.jpg`, permanent: true },
      { source: '/demo.mp4', destination: `${assetCdnOrigin}/demo.mp4`, permanent: true },
      { source: '/demo-poster.jpg', destination: `${assetCdnOrigin}/demo-poster.jpg`, permanent: true },
      { source: '/intro-480.mp4', destination: `${assetCdnOrigin}/intro-480.mp4`, permanent: true },
      { source: '/intro-720.mp4', destination: `${assetCdnOrigin}/intro-720.mp4`, permanent: true },
      { source: '/anaxly-logo.png', destination: `${assetCdnOrigin}/anaxly-logo.png`, permanent: true },
    ]
    for (const wav of [
      '/q0_language.wav',
      '/q2_name.wav',
      '/q4_class.wav',
      '/q5_board.wav',
      '/q7_pace.wav',
      '/q10_voice.wav',
    ]) {
      cdnRedirects.push({
        source: wav,
        destination: `${assetCdnOrigin}${wav}`,
        permanent: true,
      })
    }
    return cdnRedirects
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: cspHeader,
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), display-capture=()',
          },
        ],
      },
    ]
  },
}

export default nextConfig

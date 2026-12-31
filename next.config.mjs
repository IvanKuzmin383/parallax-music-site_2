/** @type {import('next').NextConfig} */
// Libvips (Sharp): без лимита параллельные /_next/image + обложки забивают все ядра cgroup → сайт "висит".
// Задаём до старта сервера; переопределить можно в панели хостинга (VIPS_CONCURRENCY).
if (typeof process !== "undefined") {
  process.env.VIPS_CONCURRENCY ??= "1"
  process.env.LIBVIPS_CONCURRENCY ??= "1"
}

// CSP: allow Yandex Metrica + Mail.Ru + Cloudflare Turnstile (loads Google closure / bubble_compiled).
// trusted-types * allow-duplicates - Metrika registers a random policy name; Turnstile needs goog#html.
// If the host (e.g. Cloudflare) adds a second CSP header with its own trusted-types, relax it there too
// or only one combined policy applies per directive depending on the proxy.
const cspDirectives = [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
    'https://challenges.cloudflare.com',
    'https://mc.yandex.ru',
    'https://mc.yandex.com',
    'https://yastatic.net',
    'https://top-fwz1.mail.ru',
    'https://www.google.com',
    'https://www.gstatic.com',
  ].join(' '),
  "style-src 'self' 'unsafe-inline'",
  // blob: - локальные превью в инструментах (сторис-видео, мастеринг и т.п.)
  "img-src 'self' data: blob: https: https://mc.yandex.ru",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  [
    // blob: - fetch локального аудио в сторис/мастеринге (иначе CSP → Failed to fetch)
    "connect-src 'self' blob: data:",
    'https://mc.yandex.ru',
    'https://mc.yandex.com',
    'https://yandex.ru',
    'wss://mc.yandex.ru',
    'wss://mc.yandex.com',
    'https://challenges.cloudflare.com',
    'https://top-fwz1.mail.ru',
  ].join(' '),
  [
    "frame-src 'self'",
    'https://challenges.cloudflare.com',
    'https://mc.yandex.ru',
    'https://mc.yandex.com',
    'https://webvisor.com',
    'https://*.webvisor.com',
    'https://www.google.com',
    'https://www.gstatic.com',
  ].join(' '),
  "worker-src 'self' blob: https://challenges.cloudflare.com",
  "frame-ancestors 'self' https://metrika.yandex.ru https://metrika.yandex.by https://metrica.yandex.com https://metrica.yandex.com.tr https://webvisor.com https://*.webvisor.com",
  'trusted-types * allow-duplicates',
].join('; ')

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: cspDirectives,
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
    // Turnstile / challenge iframes may probe WebXR; allow all origins for this feature only.
    value: 'camera=(), microphone=(), geolocation=(), xr-spatial-tracking=*',
  },
]

// Боты превью ссылок (Telegram, VK, WhatsApp…) - metadata в <head>, без streaming в body.
const htmlLimitedBots =
  /Googlebot|Google-InspectionTool|Bingbot|Slackbot|Twitterbot|facebookexternalhit|LinkedInBot|Discordbot|TelegramBot|WhatsApp|vkShare|Applebot|Pinterest|redditbot|SkypeUriPreview|ia_archiver|Viber|YandexBot|YandexImages/i

const nextConfig = {
  // На проде собираем новую версию отдельно от каталога работающего процесса.
  distDir: process.env.PARALLAX_BUILD_SLOT === 'green' ? '.next-green' : '.next',
  // Удалено ignoreBuildErrors для безопасности типов
  reactStrictMode: true,
  // Правила проекта ведём вручную в AGENTS.md.
  agentRules: false,
  // Отправляем готовый HTML. Не включаем необязательный React-рендерер Resend в серверную сборку.
  serverExternalPackages: ['pg', 'resend'],
  htmlLimitedBots,
  experimental: {
    agentUpgrade: false,
    proxyClientMaxBodySize: '120mb',
  },
  compress: true,
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    // Меньше вариантов ширины → меньше холодных прогонов Sharp на /_next/image (CPU + диск).
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 60,
  },
  async redirects() {
    return [
      {
        source: '/terms-of-use',
        destination: '/terms',
        permanent: true,
      },
      {
        source: '/ai',
        destination: '/',
        permanent: true,
      },
      {
        source: '/ai/:path*',
        destination: '/',
        permanent: true,
      },
      {
        source: '/cabinet/music/distribution',
        has: [{ type: 'query', key: 'tab', value: 'videos' }],
        destination: '/cabinet/distribution/music-video',
        permanent: true,
      },
      {
        source: '/cabinet/music/distribution',
        destination: '/cabinet/distribution/music',
        permanent: true,
      },
      {
        source: '/cabinet/music/releases',
        destination: '/cabinet/distribution/music',
        permanent: true,
      },
      {
        source: '/cabinet/music/releases/:id',
        destination: '/cabinet/distribution/music/:id',
        permanent: true,
      },
      {
        source: '/cabinet/music/videos',
        destination: '/cabinet/distribution/music-video',
        permanent: true,
      },
      {
        source: '/cabinet/design/music-video',
        destination: '/cabinet/distribution/music-video/upload',
        permanent: true,
      },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        source: '/svg logo partners/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400',
          },
        ],
      },
    ]
  },
}

export default nextConfig

import { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://parallaxmusic.ru')
  if (['radioy.ru', 'www.radioy.ru'].includes(baseUrl.hostname)) {
    return { rules: { userAgent: '*', disallow: '/' } }
  }
  
  return {
    rules: {
      userAgent: '*',
      allow: ["/api/smartlink/", "/api/blog-covers/"],
      disallow: [
        '/api/',
        '/admin26081993/',
        '/cabinet',
        '/cabinet/ai/press-release',
        '/cabinet/ai/pitch',
        '/*?etext=',
        '/*&etext=',
        '/*?ybaip=',
        '/*&ybaip=',
      ],
    },
    sitemap: `${baseUrl.origin}/sitemap.xml`,
  }
}


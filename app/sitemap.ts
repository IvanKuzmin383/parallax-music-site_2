import { MetadataRoute } from 'next'
import { getPublishedArticleIndex } from '@/lib/articles'
import { publicArticleModified } from '@/lib/article-enrichment'
import { getAllCaseStudies } from '@/data/cases'
import { PROMOTION_SLUGS } from '@/lib/promotion-pages'
import { PUBLIC_LANDINGS, SLOWED_REVERB_PUBLIC } from '@/lib/marketing/public-landings'
import { EXTRA_SERVICE_PAGES } from '@/lib/marketing/extra-service-pages'
import { freeTools } from '@/lib/marketing/public-tools'

// Статьи публикуются из админки и при старте приложения после сборки.
export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://parallaxmusic.ru').replace(/\/+$/, '')
  
  const articles = await getPublishedArticleIndex()
  const cases = getAllCaseStudies()
  
  const articleUrls = articles.map((article) => ({
    url: `${baseUrl}/blog/${article.slug}`,
    lastModified: new Date(publicArticleModified(article)),
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }))

  const caseUrls = cases.map((c) => ({
    url: `${baseUrl}/cases/${c.slug}`,
    lastModified: c.updatedAt ? new Date(c.updatedAt) : undefined,
    changeFrequency: 'monthly' as const,
    priority: 0.8,
  }))

  const hubUrls = [
    '/distribution',
    '/features',
    '/pricing',
    '/promotion',
  ].map((path) => ({
    url: `${baseUrl}${path}`,
    changeFrequency: 'monthly' as const,
    priority: 0.9,
  }))

  const landingPaths = new Set([
    ...freeTools.map(({ slug }) => '/tools/' + slug),
    ...PROMOTION_SLUGS.map((slug) => `/promotion/${slug}`),
    ...Object.values(PUBLIC_LANDINGS).map((landing) => landing.path),
    ...Object.keys(EXTRA_SERVICE_PAGES).map((slug) => `/features/${slug}`),
  ])
  const landingUrls = [...landingPaths].map((path) => ({
    url: `${baseUrl}${path}`,
    changeFrequency: 'monthly' as const,
    priority: 0.85,
  }))
  
  return [
    {
      url: baseUrl,
      changeFrequency: 'monthly' as const,
      priority: 1,
    },
    {
      url: `${baseUrl}/stihi`,
      changeFrequency: 'monthly' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}${SLOWED_REVERB_PUBLIC.path}`,
      changeFrequency: 'weekly' as const,
      priority: 0.95,
    },
    ...hubUrls,
    ...landingUrls,
    {
      url: `${baseUrl}/blog`,
      changeFrequency: 'weekly' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/cases`,
      changeFrequency: 'weekly' as const,
      priority: 0.9,
    },
    {
      url: `${baseUrl}/legal-archive`,
      changeFrequency: 'monthly' as const,
      priority: 0.4,
    },
    {
      url: `${baseUrl}/terms`,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    },
    {
      url: `${baseUrl}/offer`,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    },
    {
      url: `${baseUrl}/offer/playlist`,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    },
    {
      url: `${baseUrl}/personal-data-consent`,
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    },
    {
      url: `${baseUrl}/cookies`,
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    },
    {
      url: `${baseUrl}/offer/promotion`,
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    },
    ...articleUrls,
    ...caseUrls,
  ]
}


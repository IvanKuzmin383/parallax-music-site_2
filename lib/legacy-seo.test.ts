import assert from "node:assert/strict"
import test from "node:test"
import robots from "../app/robots"
import { getAllCaseStudies, getFeaturedCaseStudies } from "../data/cases"
import { buildCaseStudyMetadata, buildCaseStudyArticleJsonLd } from "./case-seo"

test("карта доступна на основном домене, стейдж исключён из обхода", (t) => {
  const saved = process.env.NEXT_PUBLIC_SITE_URL
  t.after(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
    else process.env.NEXT_PUBLIC_SITE_URL = saved
  })
  for (const host of ["radioy.ru", "www.radioy.ru"]) {
    process.env.NEXT_PUBLIC_SITE_URL = "https://" + host + "/"
    assert.deepEqual(robots(), { rules: { userAgent: "*", disallow: "/" } })
  }
  process.env.NEXT_PUBLIC_SITE_URL = "https://parallaxmusic.ru/"
  const result = robots()
  assert.equal(result.sitemap, "https://parallaxmusic.ru/sitemap.xml")
  const [policy] = [result.rules].flat()
  assert.ok(policy.allow?.includes("/api/blog-covers/"))
  assert.ok(policy.disallow?.includes("/api/"))
})

test("архивный отчёт доступен по старому адресу, но не заменяет примеры на главной", () => {
  const slug = "where-mountains-dream"
  const archived = getAllCaseStudies().find(entry => entry.slug === slug)
  assert.ok(archived)
  assert.equal(getFeaturedCaseStudies().some(entry => entry.slug === slug), false)
  const metadata = buildCaseStudyMetadata(slug, archived)
  assert.equal(metadata.alternates?.canonical, "/cases/" + slug)
  const schema = buildCaseStudyArticleJsonLd(slug, archived)
  assert.equal(schema.datePublished, "2026-06-06")
  assert.equal(new URL(schema.mainEntityOfPage["@id"]).pathname, "/cases/" + slug)
})

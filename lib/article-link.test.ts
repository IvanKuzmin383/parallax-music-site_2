import test from "node:test"
import assert from "node:assert/strict"
import { articleLink } from "./article-link"

test("legacy homepage and blog links stay on the current site", () => {
  assert.equal(articleLink("https://parallaxmusic.ru"), "/")
  assert.equal(articleLink("https://parallaxmusic.ru/blog/post-name_1?q=2#step"), "/blog/post-name_1?q=2#step")
  assert.equal(articleLink("https://dzen.ru/away?to=https%3A%2F%2Fparallaxmusic.ru"), "/")
  assert.equal(articleLink("https://dzen.ru/away?to=https%3A%2F%2Fplaylisthub.ru%2F"), "https://playlisthub.ru/")
})

test("do not rewrite other hosts, unrelated routes or arbitrary redirect targets", () => {
  for (const href of [
    "/pricing", "https://parallaxmusic.ru.example.com/blog/a", "https://parallaxmusic.ru//example.com",
    "https://parallaxmusic.ru/s/track", "https://dzen.ru/away?to=https://example.com", "https://dzen.ru/a/word",
    "https://", "mailto:test@example.com", "#faq",
  ]) assert.equal(articleLink(href), href)
})

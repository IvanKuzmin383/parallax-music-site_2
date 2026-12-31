import test from "node:test"
import assert from "node:assert/strict"
import { access } from "node:fs/promises"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { ExampleVideoGallery } from "../components/cabinet/shared/example-video-gallery"
import { VideoShotPhone } from "../components/cabinet/design/video-shot-phone"
import ru from "../messages/ru.json"
import en from "../messages/en.json"

test("до выбора примера галерея не подключает MP4, файлы и постеры доступны в public", async () => {
  const vertical = [1, 2, 3].map((n) => ({
    src: `/videos/vertical-examples/example-${n}.mp4`,
    title: `Пример видео ${n}`,
  }))
  const examples = [vertical]
  for (const { cabinet } of [ru, en]) {
    const { yandexVideoshot, yandexVideoshotCreation, spotifyVideoshot } = cabinet.promotion
    examples.push(yandexVideoshot.exampleVideos, yandexVideoshotCreation.exampleVideos, spotifyVideoshot.exampleVideos)
  }

  for (const videos of examples) {
    const html = renderToStaticMarkup(createElement(ExampleVideoGallery, { videos }))
    assert.doesNotMatch(html, /<video\b|\.mp4\b/i)
    assert.equal(html.match(/<button\b/g)?.length, videos.length)
    for (const video of videos) {
      await access("public" + video.src)
      if (video.src.startsWith("/videoshot/")) {
        const poster = video.src.replace(/\.mp4$/, "-poster.jpg")
        await access("public" + poster)
        assert.ok(html.includes(poster))
      }
    }
  }

  const phone = renderToStaticMarkup(createElement(VideoShotPhone, {
    src: "/videoshot/example1.mp4", poster: "/videoshot/example1-poster.jpg", label: "Пример",
  }))
  assert.match(phone, /example1-poster\.jpg/)
  assert.match(phone, /preload="none"/)
  assert.doesNotMatch(phone, /\.mp4\b/i)
})

"use client"

import dynamic from "next/dynamic"
import type { FreeToolSlug } from "@/lib/marketing/public-tools"
import type { Catalog } from "@/lib/public-tools/artist-names"

const ArtistNameCheck = dynamic(() => import("./artist-name-check"))

const editors = {
  "genre-finder": dynamic(() => import("./genre-finder")),
  "artist-name-generator": dynamic(() => import("./artist-name-generator")),
  "song-title-generator": dynamic(() => import("./song-title-generator")),
  "lrc-editor": dynamic(() => import("./lrc-editor")),
  "track-analysis": dynamic(() => import("./track-analysis")),
  "artist-photo": dynamic(() => import("./artist-photo")),
  "release-check": dynamic(() => import("./release-check")),
  "trim-audio": dynamic(() => import("./trim-audio")),
  "change-key": dynamic(() => import("./change-key")),
  bpm: dynamic(() => import("./bpm")),
  "delay-reverb": dynamic(() => import("./delay-reverb")),
  "suno-prompts": dynamic(() => import("./suno-prompts")),
  "word-stress": dynamic(() => import("./word-stress")),
  "music-visualizer": dynamic(() => import("./music-visualizer")),
  "ai-music-video": dynamic(() => import("./ai-music-video")),
  royalties: dynamic(() => import("./royalties")),
}

export function ToolEditor({ slug, automatic }: { slug: FreeToolSlug; automatic?: Catalog[] }) {
  if (slug === "artist-name-check") return <ArtistNameCheck automatic={automatic ?? []} />
  const Editor = editors[slug]
  return <Editor />
}

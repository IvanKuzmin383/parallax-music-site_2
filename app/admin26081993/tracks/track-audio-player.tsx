type TrackAudioPlayerProps = {
  src: string
  inList?: boolean
}

export function TrackAudioPlayer({ src, inList = false }: TrackAudioPlayerProps) {
  return (
    <audio
      controls
      preload="none"
      className={inList ? "admin-audio-compact" : "admin-audio-compact min-w-0 flex-1"}
      src={src}
      onClick={inList ? (e) => e.stopPropagation() : undefined}
      onPlay={(e) => {
        const current = e.currentTarget
        document.querySelectorAll("audio").forEach((el) => {
          if (el !== current) el.pause()
        })
      }}
    />
  )
}

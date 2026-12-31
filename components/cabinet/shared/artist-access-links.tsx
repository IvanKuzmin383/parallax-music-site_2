import { ARTIST_ACCOUNTS, artistAccessHref, hasArtistAccessLinks } from "@/lib/artist-access"

export function ArtistAccessLinks({ href, onOpen }: { href: string | null; onOpen: () => void }) {
  if (!hasArtistAccessLinks(href)) return null
  return (
    <div className="pb-3 pl-7 pr-3 text-xs">
      <p className="font-medium">Как получить доступ к кабинету артиста</p>
      <div className="mt-1 flex flex-wrap gap-x-3">
        {ARTIST_ACCOUNTS.map(({ anchor, name }) => (
          <a key={anchor} href={artistAccessHref(anchor)} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-7 items-center underline decoration-muted-foreground/50 underline-offset-4 hover:text-primary"
            onClick={onOpen}>
            {name}
          </a>
        ))}
      </div>
    </div>
  )
}

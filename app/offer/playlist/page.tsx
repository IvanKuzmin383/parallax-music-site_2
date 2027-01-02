import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/offer/playlist" },
  title: "Публичная оферта на размещение в плейлистах",
  description:
    "Публичная оферта Parallax Music на оказание услуг по размещению музыкальных релизов в плейлистах.",
}

export default function PlaylistOfferPage() {
  return <LegalDocumentPage documentKey="playlist" />
}

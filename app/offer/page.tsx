import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/offer" },
  title: "Публичная оферта и лицензионные условия",
  description:
    "Публичная оферта и лицензионные условия Parallax Music: услуги музыкальной дистрибуции и лицензия на фонограммы.",
}

export default function OfferPage() {
  return <LegalDocumentPage documentKey="offer" />
}

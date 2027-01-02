import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/offer/promotion" },
  title: "Публичная оферта на продвижение музыкальных релизов",
  description:
    "Публичная оферта Parallax Music на оказание услуг по продвижению музыкальных релизов.",
}

export default function PromotionOfferPage() {
  return <LegalDocumentPage documentKey="promotion" />
}

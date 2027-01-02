import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/terms" },
  title: "Условия использования",
  description: "Условия использования сайта Parallax Music.",
}

export default function TermsPage() {
  return <LegalDocumentPage documentKey="terms" />
}

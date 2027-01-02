import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/cookies" },
  title: "Политика использования файлов cookie",
  description: "Информация об использовании файлов cookie на сайте Parallax Music.",
}

export default function CookiePolicyPage() {
  return <LegalDocumentPage documentKey="cookies" />
}

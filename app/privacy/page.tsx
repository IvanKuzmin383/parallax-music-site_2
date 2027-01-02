import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "Политика конфиденциальности",
  description: "Информация об обработке персональных данных на сайте Parallax Music.",
}

export default function PrivacyPolicyPage() {
  return <LegalDocumentPage documentKey="privacy" />
}

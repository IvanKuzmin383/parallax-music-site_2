import { Metadata } from "next"
import { LegalDocumentPage } from "@/components/legal-document-page"

export const metadata: Metadata = {
  alternates: { canonical: "/personal-data-consent" },
  title: "Согласие на обработку персональных данных",
  description:
    "Согласие субъекта персональных данных на обработку ПДн при использовании сайта и личного кабинета Parallax Music.",
}

export default function PersonalDataConsentPage() {
  return <LegalDocumentPage documentKey="personal-data-consent" />
}

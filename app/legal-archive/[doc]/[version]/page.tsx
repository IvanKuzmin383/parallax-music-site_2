import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { LegalDocumentPage } from "@/components/legal-document-page"
import { findLegalEdition, LEGAL_DOCUMENTS, legalEditions, readLegalEdition } from "@/lib/legal-archive"

type Props = { params: Promise<{ doc: string; version: string }> }

export const dynamicParams = false

export function generateStaticParams() {
  return LEGAL_DOCUMENTS.flatMap(doc => legalEditions(doc).map(edition => {
    // Проверяем архив при сборке, даже если общий layout требует динамического рендеринга.
    readLegalEdition(edition)
    return { doc: doc.key, version: edition.id }
  }))
}

async function resolveEdition({ params }: Props) {
  const { doc, version } = await params
  return findLegalEdition(doc, version) ?? notFound()
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const edition = await resolveEdition(props)
  return {
    title: `${edition.doc.title} - версия ${edition.number}`,
    description: `${edition.current ? "Действующая" : "Архивная"} редакция документа «${edition.doc.title}».`,
    robots: { index: false, follow: true },
    alternates: { canonical: edition.current ? edition.doc.path : edition.href },
  }
}

export default async function LegalEditionPage(props: Props) {
  return <LegalDocumentPage edition={await resolveEdition(props)} />
}

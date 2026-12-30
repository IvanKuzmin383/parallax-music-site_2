import type { Metadata } from "next"
import { PartnerApiSwagger } from "@/components/partner-api-swagger"

export const metadata: Metadata = {
  title: "Partner API",
  description:
    "Документация Partner API Parallax Music: артисты, загрузка релизов, статусы модерации, статистика.",
  robots: {
    index: false,
    follow: false,
  },
}

export default function PartnerApiDocsPage() {
  return (
    <main id="main-content" className="min-h-screen">
      <div data-page-width data-page-start className="space-y-8 pb-20">
        <header className="max-w-3xl space-y-4">
          <h1>Партнёрский <span className="text-primary">API</span></h1>
          <p className="text-foreground/75">
            Справочник для лейблов и музыкальных сервисов. Здесь можно изучить параметры
            и примеры ответов без ввода ключа и отправки запросов.
          </p>
          <a className="inline-block text-sm underline underline-offset-4" href="/partner-api/openapi.json">
            Открыть спецификацию OpenAPI в JSON
          </a>
        </header>
        <PartnerApiSwagger />
      </div>
    </main>
  )
}

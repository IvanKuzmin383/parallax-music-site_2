"use client"

import { Suspense } from "react"
import { Spinner } from "@/components/ui/spinner"
import { ReleaseUploadWizard } from "@/components/cabinet/upload/release-upload-wizard"
import { useServicePrices } from "@/lib/cabinet/hooks/use-service-prices"

function UploadPageContent() {
  const { items } = useServicePrices()
  const prices = items?.length ? Object.fromEntries(items.map(item => [item.key, item.priceRub])) : undefined
  return <ReleaseUploadWizard initialPrices={prices} />
}

export default function CabinetUploadPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8" />
          </div>
      }
    >
      <UploadPageContent />
    </Suspense>
  )
}

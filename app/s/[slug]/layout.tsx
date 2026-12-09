import type { ReactNode } from "react"
import type { Metadata } from "next"
import { buildSmartlinkMetadata } from "@/lib/smartlink-metadata"

export const dynamic = "force-dynamic"

type SmartlinkLayoutProps = {
  children: ReactNode
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: SmartlinkLayoutProps): Promise<Metadata> {
  const { slug } = await params
  return buildSmartlinkMetadata(slug)
}

export default function SmartlinkLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* До гидрации - без чёрных полей body (#070708) вокруг фона смартлинка */}
      <style
        dangerouslySetInnerHTML={{
          __html: "html,body{background-color:#0B0B0C;}",
        }}
      />
      {children}
    </>
  )
}

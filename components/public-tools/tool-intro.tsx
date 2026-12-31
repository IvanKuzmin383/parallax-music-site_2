import Link from "next/link"
import { ArrowLeft } from "lucide-react"

export function ToolIntro({ title, description }: { title: string; description: string }) {
  return (
    <>
      <div className="pm-tool-nav">
        <Link href="/features#free-tools" className="pm-back"><ArrowLeft size={16} />Все инструменты</Link>
        <span>Бесплатно без регистрации</span>
      </div>
      <header className="pm-tool-intro">
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
    </>
  )
}

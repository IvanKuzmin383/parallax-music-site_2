"use client"

import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { ArticleForm, type ArticleApiData } from "@/app/admin26081993/components/article-form"
import type { Article } from "@/lib/articles"
import { toast } from "sonner"

export default function EditArticlePage() {
  const { id } = useParams<{ id: string }>()
  return <ArticleEditor key={id} id={id} />
}

function ArticleEditor({ id }: { id: string }) {
  const router = useRouter()
  const url = `/api/articles/${encodeURIComponent(id)}`
  const [article, setArticle] = useState<Article | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    async function loadArticle() {
      try {
        const response = await fetch(url, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        })
        if (response.status === 401) {
          router.replace("/admin26081993")
          return
        }
        if (response.status === 404) {
          setError("Статья не найдена или недоступна для редактирования")
          return
        }
        if (!response.ok) throw new Error("Failed to load article")
        const result = await response.json()
        if (result.article?.id !== id) throw new Error("Unexpected article ID")
        setArticle(result.article)
      } catch {
        if (!controller.signal.aborted) setError("Не удалось загрузить статью")
      }
    }
    void loadArticle()
    return () => controller.abort()
  }, [id, router, url])

  const handleSubmit = async (data: ArticleApiData) => {
    try {
      const response = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      })

      const result = await response.json()

      if (response.ok && result.article?.id === id) {
        toast.success("Статья обновлена")
        router.push("/admin26081993")
      } else if (response.status === 401) {
        toast.error("Сессия истекла. Войдите снова.")
        router.push("/admin26081993")
      } else {
        toast.error(result.error || "Не удалось обновить статью")
      }
    } catch (error) {
      console.error("Error updating article:", error)
      toast.error("Не удалось обновить статью")
    }
  }

  return (
    <div className="min-h-screen bg-background pt-4">
      <div className="mx-auto w-full max-w-none px-4 space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Редактировать статью</h1>
        </div>
        {error ? (
          <div role="alert" className="space-y-3">
            <p>{error}</p>
            <button type="button" className="underline" onClick={() => router.push("/admin26081993")}>
              К списку статей
            </button>
          </div>
        ) : article ? (
          <ArticleForm article={article} onSubmit={handleSubmit} onCancel={() => router.push("/admin26081993")} />
        ) : (
          <p role="status">Загружаем статью…</p>
        )}
      </div>
    </div>
  )
}

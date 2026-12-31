import { getPublishedReviews } from "@/lib/reviews"
import { ReviewsCarousel } from "@/components/reviews-carousel"

export async function Reviews({ compact = false }: { compact?: boolean }) {
  const reviews = await getPublishedReviews(compact ? 9 : 24)
  if (reviews.length === 0) return null

  if (compact) {
    return (
      <section id="reviews" aria-labelledby="home-reviews">
        <h2 id="home-reviews" className="mb-4 text-2xl font-semibold tracking-tight sm:text-3xl">Отзывы артистов</h2>
        <ReviewsCarousel reviews={reviews} />
      </section>
    )
  }

  return (
    <section id="reviews" className="py-16 border-y border-border/40 bg-card/20 backdrop-blur-sm">
      <div className="container mx-auto px-4">
        <div className="max-w-3xl mb-8">
          <h2 className="text-4xl md:text-6xl font-bold mb-3">
            <span className="text-foreground">Отзывы</span>{" "}
            <span className="text-primary">о нас</span>
          </h2>
          <p className="text-lg text-muted-foreground text-pretty">
            Отзывы артистов и партнеров о работе с нами
          </p>
        </div>

        <ReviewsCarousel reviews={reviews} />
      </div>
    </section>
  )
}

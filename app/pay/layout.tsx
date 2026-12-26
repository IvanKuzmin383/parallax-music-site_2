import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  title: "Оформление заказа",
  description: "Проверьте выбранный тариф и сумму перед оплатой в Parallax Music.",
  robots: { index: false, follow: false },
  alternates: null,
  openGraph: null,
  twitter: null,
}

export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return children
}

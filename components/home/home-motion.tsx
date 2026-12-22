"use client"

import { useEffect, useRef, type ReactNode } from "react"
import styles from "./home-showcase.module.css"

export function HomeMotion({ children }: { children: ReactNode }) {
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const main = mainRef.current
    if (!main || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue

        target.setAttribute("data-home-motion", "shown")
        observer.unobserve(target)
      }
    }, { rootMargin: "0px 0px 18px" })

    const targets = main.querySelectorAll<HTMLElement>("[data-home-reveal]")
    const viewportBottom = window.innerHeight

    for (const target of targets) {
      if (target.getBoundingClientRect().top <= viewportBottom) continue

      target.dataset.homeMotion = "pending"
      observer.observe(target)
    }

    return () => {
      observer.disconnect()
      for (const target of targets) delete target.dataset.homeMotion
    }
  }, [])

  return <main ref={mainRef} id="main-content" className={styles.page}>{children}</main>
}

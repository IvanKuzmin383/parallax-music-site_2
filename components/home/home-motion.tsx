"use client"

import { useEffect, useRef, type ReactNode } from "react"
import styles from "./home-showcase.module.css"

function animateStats(stats: HTMLElement, reducedMotion: MediaQueryList) {
  const counters = Array.from(stats.querySelectorAll<HTMLElement>("[data-home-count]"), (element) => ({
    element,
    value: Number(element.dataset.homeCount),
    finalText: element.textContent,
  }))
  const formatter = new Intl.NumberFormat("ru-RU")
  const duration = 1050
  const start = performance.now()
  let frame: number

  const finish = () => {
    for (const { element, finalText } of counters) element.textContent = finalText
  }

  const tick = (time: number) => {
    const progress = Math.max(0, (time - start) / duration)
    if (progress >= 1 || reducedMotion.matches) {
      finish()
      return
    }

    const eased = 1 - (1 - progress) ** 2.5
    for (const { element, value } of counters) {
      element.textContent = `${formatter.format(Math.floor(value * eased))}+`
    }
    frame = window.requestAnimationFrame(tick)
  }

  for (const { element } of counters) element.textContent = "0+"
  frame = window.requestAnimationFrame(tick)

  return () => {
    window.cancelAnimationFrame(frame)
    finish()
  }
}

export function HomeMotion({ children }: { children: ReactNode }) {
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const main = mainRef.current
    if (!main || !("IntersectionObserver" in window)) return

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
    if (reducedMotion.matches) return

    const stats = main.querySelector<HTMLElement>("[data-home-stats]")
    let stopCounting: (() => void) | undefined

    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue

        target.setAttribute("data-home-motion", "shown")
        if (stats && target === stats && !reducedMotion.matches) {
          stopCounting = animateStats(stats, reducedMotion)
        }
        observer.unobserve(target)
      }
    }, { rootMargin: "0px 0px 18px" })

    const targets = main.querySelectorAll<HTMLElement>("[data-home-reveal]")
    const viewportBottom = window.innerHeight

    for (const target of targets) {
      const belowViewport = target.getBoundingClientRect().top > viewportBottom
      if (belowViewport) target.dataset.homeMotion = "pending"
      if (belowViewport || target === stats) observer.observe(target)
    }

    return () => {
      observer.disconnect()
      stopCounting?.()
      for (const target of targets) delete target.dataset.homeMotion
    }
  }, [])

  return <main ref={mainRef} id="main-content" className={styles.page}>{children}</main>
}

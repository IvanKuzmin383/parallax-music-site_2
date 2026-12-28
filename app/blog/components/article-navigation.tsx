"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, List } from "lucide-react"
import type { ArticleSection } from "@/lib/article-outline"
import styles from "./article.module.css"

export function ArticleNavigation({ sections }: { sections: ArticleSection[] }) {
  const nav = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const headings = sections.map(({ id }) => document.getElementById(id))
    const first = headings[0]
    if (!first?.parentElement) return
    const style = getComputedStyle(first)
    let frame = 0
    function update() {
      frame = 0
      // Use the same offset as native fragment navigation, including the mobile bar.
      const top = parseFloat(style.scrollMarginTop) + 2
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const current = atEnd ? headings.length - 1 : headings.findLastIndex(h => h && h.getBoundingClientRect().top <= top)
      setActive(Math.max(0, current))
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(first.parentElement)
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    update()
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      cancelAnimationFrame(frame)
    }
  }, [sections])

  useEffect(() => {
    const container = list.current
    const link = container?.querySelector('[aria-current="location"]')
    if (!container || !link || !container.clientHeight) return
    const { top, bottom } = link.getBoundingClientRect()
    const bounds = container.getBoundingClientRect()
    if (top < bounds.top) container.scrollTop += top - bounds.top
    if (bottom > bounds.bottom) container.scrollTop += bottom - bounds.bottom
  }, [active, open])

  useEffect(() => {
    if (!open) return
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener("pointerdown", closeOutside)
    document.addEventListener("focusin", closeOutside)
    return () => {
      document.removeEventListener("pointerdown", closeOutside)
      document.removeEventListener("focusin", closeOutside)
    }
  }, [open])

  return (
    <nav ref={nav} className={styles.nav} aria-label="Содержание статьи"
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          setOpen(false)
          toggle.current?.focus()
        }
      }}
    >
      <p className={styles.label}>В статье</p>
      <button ref={toggle} type="button" className={styles.toggle}
        aria-controls="article-sections" aria-expanded={open}
        onClick={() => {
          if (!open && nav.current && nav.current.getBoundingClientRect().bottom > window.innerHeight * .35) {
            nav.current.scrollIntoView({ block: "start" })
          }
          setOpen(!open)
        }}
      >
        <List size={18} aria-hidden /> Содержание
        <span>{active + 1} из {sections.length}</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      <ol ref={list} id="article-sections" className={styles.list}>
        {sections.map(({ title, id }, index) => (
          <li key={id}>
            <a href={"#" + id} aria-current={active === index ? "location" : undefined}
              onClick={() => setOpen(false)}>
              <span aria-hidden>{String(index + 1).padStart(2, "0")}</span>
              {title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

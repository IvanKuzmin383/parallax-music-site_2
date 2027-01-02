"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  CreditCard,
  Disc3,
  FileText,
  Search,
  Settings,
  Sparkles,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react"
import { Input } from "@/components/ui/input"
import {
  CABINET_SIDEBAR_NAV,
  FINANCE_SUB_NAV,
} from "@/lib/cabinet/navigation"
import { getVisibleServicesCatalog } from "@/lib/cabinet/services-catalog"
import { useReleaseCatalog } from "@/lib/cabinet/hooks/use-release-catalog"
import { releaseDetailHref } from "@/lib/cabinet/release-presenters"
import { openCabinetSupportChat } from "@/components/cabinet/support/cabinet-support-chat"
import { cn } from "@/lib/utils"

type SearchHit = {
  id: string
  title: string
  subtitle?: string
  /** Доп. слова для поиска (старые названия, синонимы). */
  keywords?: string[]
  href: string
  group: "pages" | "releases" | "services"
  Icon: LucideIcon
}

const EXTRA_PAGES: SearchHit[] = [
  {
    id: "balance",
    title: "Баланс",
    subtitle: "Финансы кабинета",
    keywords: ["баланс", "кошелёк", "кошелек", "деньги", "wallet"],
    href: "/cabinet/finance/balance",
    group: "pages",
    Icon: Wallet,
  },
  {
    id: "tariffs",
    title: "Тарифы",
    subtitle: "Подписка и оплата",
    keywords: ["тариф", "тарифы", "подписка", "оплата", "план"],
    href: "/cabinet/subscription",
    group: "pages",
    Icon: CreditCard,
  },
  {
    id: "settings-security",
    title: "Безопасность",
    subtitle: "Пароль, 2FA, сессии",
    href: "/cabinet/settings?tab=security",
    group: "pages",
    Icon: Settings,
  },
  {
    id: "upload",
    title: "Загрузить релиз",
    subtitle: "Новый сингл или альбом",
    href: "/cabinet/upload",
    group: "pages",
    Icon: Disc3,
  },
  {
    id: "support",
    title: "Поддержка",
    subtitle: "Чат с менеджером",
    keywords: ["чат", "помощь", "вопрос", "тикет"],
    href: "/cabinet?support=1",
    group: "pages",
    Icon: FileText,
  },
]

function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ")
}

function matchesQuery(haystack: string, q: string): boolean {
  const h = normalize(haystack)
  const parts = normalize(q).split(" ").filter(Boolean)
  return parts.every((p) => h.includes(p))
}

const GROUP_LABEL: Record<SearchHit["group"], string> = {
  pages: "Разделы",
  releases: "Релизы",
  services: "Услуги",
}

export function CabinetGlobalSearch({ className }: { className?: string }) {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [open, setSearchOpen] = useState(false)
  const { releases, loading, error, total } = useReleaseCatalog({ query, enabled: open, suggestions: true })
  const [activeId, setActiveId] = useState<string | null>(null)
  function setOpen(value: boolean) {
    setSearchOpen(value)
    if (!value) setActiveId(null)
  }
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return
      if (event.code !== "KeyK" || document.querySelector('[role="dialog"][data-state="open"]')) return
      event.preventDefault()
      setOpen(true)
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [])

  const listRef = useRef<HTMLDivElement>(null)

  const catalog = useMemo(() => {
    const pages: SearchHit[] = [
      ...CABINET_SIDEBAR_NAV.map((item) => ({
        id: `nav-${item.id}`,
        title: item.label,
        href: item.href,
        group: "pages" as const,
        Icon: item.icon,
        keywords:
          item.id === "finance"
            ? ["баланс", "кошелёк", "кошелек", "деньги", "wallet"]
            : item.id === "settings"
              ? ["тариф", "тарифы", "подписка", "профиль", "оплата"]
              : undefined,
      })),
      ...FINANCE_SUB_NAV.map((item) => ({
        id: `fin-${item.id}`,
        title: item.label,
        subtitle: "Финансы",
        href: item.href,
        group: "pages" as const,
        Icon: item.icon,
        keywords:
          item.id === "finance"
            ? ["баланс", "кошелёк", "кошелек", "деньги", "wallet"]
            : undefined,
      })),
      ...EXTRA_PAGES,
    ]

    const services: SearchHit[] = getVisibleServicesCatalog().map((s) => ({
      id: `svc-${s.slug}`,
      title: s.title,
      subtitle: s.shortDescription,
      href: s.href,
      group: "services" as const,
      Icon: Sparkles,
    }))

    return { pages, services }
  }, [])

  const hits = useMemo(() => {
    const q = query.trim()
    // Сервер также ищет по трекам и кодам, которых нет в заголовке подсказки.
    const releaseHits: SearchHit[] = (loading || error ? [] : releases).map((r) => ({
      id: `rel-${r.id}`,
      title: r.title || "Без названия",
      subtitle: [r.artist, r.status].filter(Boolean).join(" · "),
      href: releaseDetailHref(r),
      group: "releases" as const,
      Icon: Disc3,
    }))

    if (q.length < 1) {
      // Быстрые подсказки без запроса
      return [
        ...catalog.pages.slice(0, 6),
        ...releaseHits.slice(0, 4),
      ]
    }

    const filter = (list: SearchHit[]) =>
      list.filter((h) => {
        if (matchesQuery(h.title, q)) return true
        if (h.subtitle && matchesQuery(h.subtitle, q)) return true
        if (h.keywords?.some((kw) => matchesQuery(kw, q) || matchesQuery(q, kw))) {
          return true
        }
        return false
      })

    // Один адрес может быть и в навигации, и в подсказках с другими ключевыми словами.
    const pages = filter(catalog.pages).filter(
      (hit, index, matches) => matches.findIndex((item) => item.href === hit.href) === index,
    )
    return [
      ...pages.slice(0, 6),
      ...releaseHits,
      ...filter(catalog.services).slice(0, 6),
    ]
  }, [catalog, query, releases, loading, error])

  // Пока приходят релизы, пользователь уже мог выбрать услугу стрелками.
  const activeIndex = Math.max(0, hits.findIndex((hit) => hit.id === activeId))
  const releaseNotice = loading ? "Ищем релизы..." : error ? "Не удалось загрузить релизы" : null

  const grouped = useMemo(() => {
    const order: SearchHit["group"][] = ["pages", "releases", "services"]
    return order
      .map((group) => ({
        group,
        items: hits.filter((h) => h.group === group),
      }))
      .filter((g) => g.items.length > 0)
  }, [hits])

  useEffect(() => {
    if (open) listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [open, activeIndex, query, hits])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [])

  const go = (href: string) => {
    setOpen(false)
    setQuery("")
    try {
      const url = new URL(href, "http://local")
      if (url.searchParams.get("support") === "1") {
        openCabinetSupportChat()
        return
      }
    } catch {
      // fall through
    }
    router.push(href)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      e.preventDefault()
      setOpen(true)
      return
    }
    if (!open) return
    if (e.key === "Escape") {
      setOpen(false)
      return
    }
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActiveId(hits[Math.min(activeIndex + 1, hits.length - 1)]?.id ?? null)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActiveId(hits[Math.max(activeIndex - 1, 0)]?.id ?? null)
    } else if (e.key === "Enter") {
      e.preventDefault()
      const hit = hits[activeIndex]
      if (hit) go(hit.href)
    }
  }

  let flatIndex = -1

  return (
    <div ref={rootRef} className={cn("min-w-0 sm:relative", className)}>
      <div className="cabinet-search relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          aria-keyshortcuts="Control+k Meta+k"
          value={query}
          onChange={(e) => {
            setActiveId(null)
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={(event) => {
            if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[role="dialog"]')) return
            setOpen(true)
          }}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          placeholder="Поиск"
          className="h-9 border-0 bg-muted/25 pl-8 pr-1 text-sm shadow-none focus-visible:ring-2 sm:pl-9 sm:pr-3"
          role="combobox"
          aria-autocomplete="list"
          aria-label="Поиск по кабинету"
          aria-expanded={open}
          aria-controls={open ? "cabinet-global-search-list" : undefined}
          aria-activedescendant={open && hits[activeIndex] ? `cabinet-search-option-${activeIndex}` : undefined}
          autoComplete="off"
        />
        {open && (
          <button
            type="button"
            tabIndex={-1}
            className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground sm:hidden"
            aria-label="Закрыть поиск"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              inputRef.current?.blur()
              setOpen(false)
            }}
          >
            <X className="size-4" />
          </button>
        )}
        <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground lg:block">Ctrl K</kbd>
      </div>

      {open ? (
        <div
          id="cabinet-global-search-list"
          ref={listRef}
          className="absolute inset-x-3 top-full z-50 overflow-hidden rounded-xl border border-border/70 bg-popover shadow-lg sm:inset-x-auto sm:left-0 sm:top-[calc(100%+0.35rem)] sm:w-96"
          role="listbox"
          aria-label="Результаты поиска"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="cabinet-sidebar-scroll max-h-[min(22rem,70vh)] overflow-y-auto overscroll-contain p-1.5">
            {hits.length === 0 ? (
              <p role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
                {releaseNotice ?? "Ничего не найдено"}
              </p>
            ) : (
              grouped.map(({ group, items }) => (
                <div key={group} className="mb-1 last:mb-0">
                  <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {GROUP_LABEL[group]}
                    {group === "releases" && query.trim() && total > items.length
                      ? ` · ${items.length} из ${total}`
                      : null}
                    {query.trim().length === 0 && group === "pages"
                      ? " · подсказки"
                      : null}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((hit) => {
                      flatIndex += 1
                      const idx = flatIndex
                      const active = idx === activeIndex
                      const Icon = hit.Icon
                      return (
                        <li key={hit.id}>
                          <Link
                            href={hit.href}
                            id={`cabinet-search-option-${idx}`}
                            tabIndex={-1}
                            role="option"
                            aria-selected={active}
                            className={cn(
                              "flex min-w-0 items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                              active ? "bg-accent" : "hover:bg-accent/60",
                            )}
                            onMouseEnter={() => setActiveId(hit.id)}
                            onClick={(e) => {
                              e.preventDefault()
                              go(hit.href)
                            }}
                          >
                            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-foreground">
                                {hit.title}
                              </span>
                              {hit.subtitle ? (
                                <span className="block truncate text-xs text-muted-foreground">
                                  {hit.subtitle}
                                </span>
                              ) : null}
                            </span>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))
            )}
          </div>
          <div className="border-t border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
            {hits.length > 0 && releaseNotice && <p role="status">{releaseNotice}</p>}
            ↑↓ навигация · Enter открыть · Esc закрыть
          </div>
        </div>
      ) : null}
    </div>
  )
}

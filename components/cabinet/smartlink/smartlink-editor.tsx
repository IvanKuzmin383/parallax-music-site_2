"use client"

import { walletRequest } from "@/lib/cabinet/wallet-request"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  GripVertical,
  Loader2,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"
import {
  CabinetApplyCouponControl,
  couponPaymentPayload,
  type ApplicableCouponPreview,
} from "@/components/cabinet/shared/cabinet-apply-coupon"
import { SmartlinkLanding } from "@/components/smartlink/smartlink-landing"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import {
  DEFAULT_SMARTLINK_THEME,
  SMARTLINK_ACCENT_NONE,
  SMARTLINK_ACCENT_SWATCHES,
  SMARTLINK_ANIMATION_META,
  SMARTLINK_ANIMATIONS,
  SMARTLINK_ANIM_SPEED_MAX,
  SMARTLINK_ANIM_SPEED_MIN,
  SMARTLINK_BG_STYLES,
  SMARTLINK_BG_STYLE_META,
  SMARTLINK_BUTTON_FORMATS,
  SMARTLINK_BUTTON_FORMAT_META,
  SMARTLINK_BUTTON_STYLES,
  SMARTLINK_COVER_FORMATS,
  SMARTLINK_COVER_FORMAT_META,
  SMARTLINK_COVER_SHAPES,
  SMARTLINK_FONTS,
  SMARTLINK_FONT_META,
  SMARTLINK_HOVER_EFFECTS,
  SMARTLINK_HOVER_EFFECT_META,
  SMARTLINK_PLATFORM_LAYOUTS,
  SMARTLINK_PLATFORM_LAYOUT_META,
  SMARTLINK_PRESETS,
  SMARTLINK_PRESET_LOOK,
  SMARTLINK_PRESET_META,
  isSmartlinkAccentNone,
  isSmartlinkPresetModified,
  SMARTLINK_PREVIEW_AUDIO_DURATION_SEC,
  SMARTLINK_PREVIEW_AUDIO_START_MAX,
  getOrderedSmartlinkLinks,
  normalizeAccentHex,
  normalizeSmartlinkAccent,
  parseSmartlinkTheme,
  resolveSmartlinkAccentHex,
  smartlinkForcesIcons,
  type SmartlinkAnimation,
  type SmartlinkBgStyle,
  type SmartlinkButtonStyle,
  type SmartlinkCoverShape,
  type SmartlinkExtraLink,
  type SmartlinkFont,
  type SmartlinkHoverEffect,
  type SmartlinkPlatformLayout,
  type SmartlinkPreset,
  type SmartlinkTheme,
} from "@/lib/smartlink-theme"
import { smartlinkPublicUrl } from "@/lib/smartlink-public-origin"
import {
  PLATFORM_ICON_SRC,
  SMARTLINK_PLATFORMS,
  normalizePlatformLinks,
  platformLabel,
  type PlatformLinkKey,
  type PlatformLinks,
} from "@/lib/smartlink-platforms"
import {
  DEFAULT_SMARTLINK_SOCIALS,
  SOCIAL_ICON_SRC,
  SMARTLINK_SOCIALS,
  SMARTLINK_SOCIAL_ICON_STYLES,
  type SmartlinkSocialIconStyle,
  type SmartlinkSocialItem,
  type SmartlinkSocialKey,
  type SmartlinkSocialPosition,
} from "@/lib/smartlink-socials"
import { TOOLS_SMARTLINK_ACTIVE_DAYS } from "@/lib/tools-smartlink-pricing"
import { useCabinetSession } from "@/lib/cabinet/hooks/cabinet-session-provider"
import { cn } from "@/lib/utils"

type SmartlinkApiPayload = {
  releaseId: string | null
  trackId: string
  title: string
  artist: string
  coverUrl: string | null
  status: string
  theme: SmartlinkTheme
  platformLinks: PlatformLinks
  smartlinkSlug: string | null
  publicPath: string | null
  publicUrl: string | null
  isPublic: boolean
  smartlinkPublic?: boolean
  canEnablePromo?: boolean
  defaultPreviewStartSec?: number
  isReleaseBound?: boolean
  eligible?: boolean
  needsPayment?: boolean
  priceRub?: number
  hasPreviewAudio?: boolean
  previewAudioUrl?: string | null
  uploadedClip?: boolean
}

export type SmartlinkEditorProps = { releaseKey: string } | { smartlinkId: string }

type ToolsSmartlinkApiRaw = {
  id: string
  slug: string
  title: string
  artistName: string
  coverUrl: string | null
  hasPreviewAudio: boolean
  previewAudioUrl?: string | null
  uploadedClip?: boolean
  theme: SmartlinkTheme
  platformLinks: PlatformLinks
  status: string
  publicPath: string
  publicUrl?: string | null
  isPublic: boolean
  isReleaseBound: boolean
  needsPayment: boolean
  priceRub?: number | null
}

function mapToolsPayload(json: ToolsSmartlinkApiRaw): SmartlinkApiPayload {
  return {
    releaseId: null,
    trackId: json.id,
    title: json.title,
    artist: json.artistName,
    coverUrl: json.coverUrl,
    status: json.status,
    theme: json.theme,
    platformLinks: json.platformLinks,
    smartlinkSlug: json.slug,
    publicPath: json.publicPath,
    publicUrl: json.publicUrl ?? null,
    isPublic: json.isPublic,
    isReleaseBound: json.isReleaseBound,
    needsPayment: json.needsPayment,
    priceRub: typeof json.priceRub === "number" && Number.isFinite(json.priceRub) && json.priceRub >= 0
      ? json.priceRub
      : undefined,
    hasPreviewAudio: json.hasPreviewAudio,
    uploadedClip: json.uploadedClip,
    previewAudioUrl: json.previewAudioUrl ?? null,
  }
}

const BUTTON_LABELS: Record<SmartlinkButtonStyle, string> = {
  solid: "Плотные",
  outline: "Контур",
  soft: "Приглушённые",
  glass: "Матовые",
  bare: "Без фона",
}

const COVER_LABELS: Record<SmartlinkCoverShape, string> = {
  rounded: "Скругление",
  soft: "Мягкие",
  square: "Квадрат",
}

const SOCIAL_STYLE_LABELS: Record<SmartlinkSocialIconStyle, string> = {
  glass: "Матовые",
  flat: "Плитки",
  bare: "Без фона",
}

function PresetSwatch({ preset, accent }: { preset: SmartlinkPreset; accent: string }) {
  const base = "relative h-7 w-full overflow-hidden rounded-md border border-white/10"
  if (preset === "sheet" || preset === "ticket") {
    return (
      <div className={cn(base, "bg-[#F3EFE6] p-1")}>
        <div
          className={cn(
            "h-full w-full",
            preset === "ticket" ? "rounded-sm border border-dashed border-black/30" : "rounded-full",
          )}
          style={{ backgroundColor: accent }}
        />
      </div>
    )
  }
  if (preset === "neon") {
    return (
      <div className={cn(base, "bg-[#0B0B0C] p-1")}>
        <div
          className="h-full w-full rounded-full border bg-transparent"
          style={{
            borderColor: accent,
            boxShadow: `0 0 8px ${accent}`,
          }}
        />
      </div>
    )
  }
  if (preset === "vinyl" || preset === "rave") {
    return (
      <div className={cn(base, "flex items-center justify-center gap-0.5 bg-[#111] p-1")}>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={cn(
              "h-3 w-3 border border-white/25",
              preset === "vinyl" ? "rounded-full" : "rounded-sm",
            )}
            style={{
              backgroundColor: i === 1 ? accent : "rgba(255,255,255,0.12)",
              boxShadow: preset === "rave" && i === 1 ? `0 0 6px ${accent}` : undefined,
            }}
          />
        ))}
      </div>
    )
  }
  if (preset === "cassette") {
    return (
      <div
        className={cn(base, "relative p-1")}
        style={{
          backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.25), rgba(0,0,0,0.45)), linear-gradient(135deg, ${accent}, #222)`,
        }}
      >
        <div className="absolute inset-x-1.5 top-[28%] flex h-[36%] items-center justify-between rounded-sm bg-black/55 px-1">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2a2a30] ring-1 ring-white/20" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#2a2a30] ring-1 ring-white/20" />
        </div>
      </div>
    )
  }
  if (preset === "polaroid") {
    return (
      <div className={cn(base, "bg-[#1a1714] p-1")}>
        <div className="flex h-full w-full flex-col bg-[#f7f4ee] p-0.5">
          <div className="min-h-0 flex-1" style={{ backgroundColor: accent }} />
          <div className="mt-0.5 h-1 bg-[#e8e4dc]" />
        </div>
      </div>
    )
  }
  if (preset === "vhs") {
    return (
      <div className={cn(base, "bg-[#050814] p-1")}>
        <div className="relative h-full w-full bg-[#0a1430]">
          <div className="absolute inset-x-0 top-1/3 h-px bg-cyan-400/40" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-cyan-400/25" />
          <span className="absolute left-0.5 top-0.5 text-[6px] text-cyan-200">▶</span>
        </div>
      </div>
    )
  }
  if (preset === "orbit") {
    return (
      <div className={cn(base, "relative bg-[#0B0B0C]")}>
        <span
          className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ backgroundColor: accent }}
        />
        {[0, 1, 2, 3].map((i) => {
          const a = ((i / 4) * 360 - 90) * (Math.PI / 180)
          return (
            <span
              key={i}
              className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/50"
              style={{
                left: `${50 + 32 * Math.cos(a)}%`,
                top: `${50 + 32 * Math.sin(a)}%`,
              }}
            />
          )
        })}
      </div>
    )
  }
  if (preset === "holo") {
    return (
      <div className={cn(base, "bg-[#0B0B0C] p-1")}>
        <div
          className="h-full w-full rounded-full"
          style={{
            backgroundImage: `linear-gradient(120deg, ${accent}, #7dd3fc, ${accent})`,
            opacity: 0.85,
          }}
        />
      </div>
    )
  }
  if (preset === "diary") {
    return (
      <div
        className={cn(base, "bg-[#f4efe4] p-1")}
        style={{
          backgroundImage:
            "repeating-linear-gradient(transparent 0 5px, rgba(80,120,180,0.25) 5px 6px)",
        }}
      >
        <div className="h-full w-full border border-black/10 bg-white/50" />
      </div>
    )
  }
  if (preset === "terminal") {
    return (
      <div className={cn(base, "flex items-center bg-[#0B0B0C] px-1.5 font-mono text-[9px] text-white/70")}>
        &gt; listen
      </div>
    )
  }
  if (preset === "poster") {
    return (
      <div className={cn(base, "bg-[#111]")}>
        <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent" />
        <div className="absolute bottom-0.5 left-1 text-[8px] font-bold text-white">TITLE</div>
      </div>
    )
  }
  if (preset === "carbon") {
    return (
      <div
        className={cn(base, "p-1")}
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, rgba(255,255,255,0.08) 0 1px, transparent 1px 6px), #121214",
        }}
      >
        <div className="h-full w-full rounded-sm bg-white/10" />
      </div>
    )
  }
  if (preset === "blur" || preset === "glass") {
    return (
      <div className={cn(base, "bg-[#1a1a1e] p-1")}>
        <div
          className="h-full w-full rounded-full opacity-80"
          style={{
            backgroundColor: `color-mix(in srgb, ${accent} 40%, rgba(255,255,255,0.2))`,
          }}
        />
      </div>
    )
  }
  return (
    <div className={cn(base, "bg-[#0B0B0C] p-1")}>
      <div
        className={cn(
          "h-full w-full",
          preset === "inkblot" ? "rounded-[40%]" : "rounded-sm",
        )}
        style={{ backgroundColor: accent }}
      />
    </div>
  )
}

function PresetPickButton({
  preset,
  accent,
  active,
  modified,
  onPick,
}: {
  preset: SmartlinkPreset
  accent: string
  active: boolean
  modified?: boolean
  onPick: () => void
}) {
  const meta = SMARTLINK_PRESET_META[preset]
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={cn(
        "relative rounded-lg border p-1.5 text-left transition-all",
        active
          ? "border-primary bg-primary/20 shadow-[0_0_0_2px_var(--primary)]"
          : "border-border/80 bg-card/20 hover:border-primary/50 hover:bg-card/40",
      )}
    >
      {active ? (
        <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
          ✓
        </span>
      ) : null}
      <PresetSwatch preset={preset} accent={accent} />
      <p
        className={cn(
          "mt-1 truncate text-xs font-semibold leading-tight",
          active ? "text-primary" : "text-foreground",
        )}
      >
        {meta.label}
      </p>
      {active && modified ? (
        <p className="mt-0.5 text-[10px] font-medium text-muted-foreground">Изменён</p>
      ) : null}
    </button>
  )
}

function Segmented<T extends string>({
  value,
  options,
  labels,
  onChange,
  cols,
  disabled,
}: {
  value: T
  options: readonly T[]
  labels: Record<T, string>
  onChange: (next: T) => void
  cols?: number
  disabled?: boolean
}) {
  return (
    <div className={cn("flex flex-wrap gap-1.5", disabled && "pointer-events-none opacity-45")}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          disabled={disabled}
          onClick={() => onChange(option)}
          className={cn(
            "rounded-lg border px-2.5 py-2 text-sm font-medium leading-snug whitespace-nowrap transition-colors",
            cols && cols >= 5 ? "px-2 text-[13px]" : null,
            value === option
              ? "border-primary bg-primary/20 text-primary shadow-[0_0_0_1px_var(--primary)]"
              : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
          )}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked)
      }}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-3 text-left text-sm",
        disabled && "cursor-not-allowed opacity-45",
      )}
    >
      <span>{label}</span>
      <span
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors",
          checked ? "bg-primary" : "bg-muted",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform",
            checked ? "left-[1.35rem]" : "left-0.5",
          )}
        />
      </span>
    </button>
  )
}

function EditorSection({
  title,
  defaultOpen = false,
  children,
  trailing,
}: {
  title: string
  defaultOpen?: boolean
  children: ReactNode
  trailing?: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="rounded-2xl border border-border/80 bg-card/30">
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-base font-semibold"
        >
          <ChevronDown
            className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")}
          />
          <span className="truncate">{title}</span>
        </button>
        {trailing}
      </div>
      {open ? <div className="space-y-4 p-4">{children}</div> : null}
    </section>
  )
}

function DetailFold({
  title,
  value,
  defaultOpen = false,
  children,
}: {
  title: string
  value?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-xl border border-border/60 bg-muted/20">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
      >
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="min-w-0 flex-1 text-sm font-medium">{title}</span>
        {value ? <span className="shrink-0 text-xs font-medium text-primary">{value}</span> : null}
      </button>
      {open ? <div className="space-y-2 border-t border-border/50 px-3 pb-3 pt-2">{children}</div> : null}
    </div>
  )
}

export function SmartlinkEditor(props: SmartlinkEditorProps) {
  const isTools = "smartlinkId" in props
  const releaseKey = isTools ? "" : props.releaseKey
  const smartlinkId = isTools ? props.smartlinkId : ""
  const { user, refresh: refreshSession } = useCabinetSession()

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [paying, setPaying] = useState(false)
  const [applyCoupon, setApplyCoupon] = useState(false)
  const [couponPreview, setCouponPreview] = useState<ApplicableCouponPreview | null>(null)
  const onCouponAppliedChange = useCallback(
    (next: boolean, preview: ApplicableCouponPreview | null) => {
      setApplyCoupon(next)
      setCouponPreview(preview)
    },
    []
  )
  const [data, setData] = useState<SmartlinkApiPayload | null>(null)
  const isExternal = isTools && data?.isReleaseBound === false
  const [theme, setTheme] = useState<SmartlinkTheme>(DEFAULT_SMARTLINK_THEME)
  const [platformLinks, setPlatformLinks] = useState<PlatformLinks>({})
  const [slug, setSlug] = useState("")
  const [title, setTitle] = useState("")
  const [artist, setArtist] = useState("")
  const [customAccent, setCustomAccent] = useState(DEFAULT_SMARTLINK_THEME.accent)
  const [copied, setCopied] = useState(false)
  const [dragKey, setDragKey] = useState<PlatformLinkKey | null>(null)
  const [addPlatformOpen, setAddPlatformOpen] = useState(false)
  const [addSocialOpen, setAddSocialOpen] = useState(false)
  const [promoPublic, setPromoPublic] = useState(false)
  const [coverTick, setCoverTick] = useState(0)
  const [audioTick, setAudioTick] = useState(0)
  const [audioUploading, setAudioUploading] = useState(false)
  const [audioUploadPercent, setAudioUploadPercent] = useState(0)
  const [audioUploadName, setAudioUploadName] = useState<string | null>(null)
  const [coverUploading, setCoverUploading] = useState(false)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const audioInputRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true)
    try {
      if (isTools) {
        const res = await fetch(`/api/cabinet/tools/smartlinks/${smartlinkId}`, {
          credentials: "include",
        })
        if (!res.ok) {
          if (!opts?.silent) setData(null)
          return
        }
        const json = mapToolsPayload((await res.json()) as ToolsSmartlinkApiRaw)
        setData(json)
        setTitle(json.title)
        setArtist(json.artist)
        const nextTheme = parseSmartlinkTheme(json.theme)
        setTheme(nextTheme)
        setCustomAccent(isSmartlinkAccentNone(nextTheme.accent) ? "" : nextTheme.accent)
        setPlatformLinks(normalizePlatformLinks(json.platformLinks))
        setSlug(json.smartlinkSlug ?? "")
        return
      }

      const res = await fetch(`/api/cabinet/smartlink/${releaseKey}`, { credentials: "include" })
      if (!res.ok) {
        setData(null)
        return
      }
      const json = (await res.json()) as SmartlinkApiPayload & { importedId?: string }
      if (json.importedId) {
        window.location.replace(`/cabinet/tools/smartlinks/${encodeURIComponent(json.importedId)}`)
        return
      }
      setData(json)
      setTitle(json.title)
      setArtist(json.artist)
      const parsedTheme = parseSmartlinkTheme(json.theme)
      const defaultStart =
        typeof json.defaultPreviewStartSec === "number" ? json.defaultPreviewStartSec : 0
      // Если хук ещё не настраивали - подставляем секунду из карточки релиза (TikTok)
      const nextTheme =
        !json.hasPreviewAudio && !parsedTheme.previewAudioEnabled &&
        parsedTheme.previewAudioStartSec === 0 &&
        defaultStart > 0
          ? { ...parsedTheme, previewAudioStartSec: defaultStart }
          : parsedTheme
      setTheme(nextTheme)
      setCustomAccent(isSmartlinkAccentNone(nextTheme.accent) ? "" : nextTheme.accent)
      setPlatformLinks(normalizePlatformLinks(json.platformLinks))
      setSlug(json.smartlinkSlug ?? "")
      setPromoPublic(Boolean(json.smartlinkPublic))
    } finally {
      setLoading(false)
    }
  }, [isTools, releaseKey, smartlinkId])

  useEffect(() => {
    void load()
  }, [load])

  const socials = theme.socials ?? { ...DEFAULT_SMARTLINK_SOCIALS, items: [] }

  const activePlatformKeys = useMemo(() => {
    const present = SMARTLINK_PLATFORMS.filter((p) => Boolean(platformLinks[p.key]?.trim())).map(
      (p) => p.key,
    )
    const order = theme.platformOrder?.filter((key) => present.includes(key)) ?? []
    const rest = present.filter((key) => !order.includes(key))
    return [...order, ...rest]
  }, [platformLinks, theme.platformOrder])

  const availableToAdd = useMemo(
    () => SMARTLINK_PLATFORMS.filter((p) => !platformLinks[p.key]?.trim()),
    [platformLinks],
  )

  const availableSocials = useMemo(
    () => SMARTLINK_SOCIALS.filter((s) => !socials.items.some((i) => i.network === s.key)),
    [socials.items],
  )

  const previewTheme = useMemo(() => {
    const accent =
      customAccent.trim() === "" && isSmartlinkAccentNone(theme.accent)
        ? SMARTLINK_ACCENT_NONE
        : normalizeSmartlinkAccent(customAccent) ?? theme.accent
    return parseSmartlinkTheme({
      ...theme,
      accent,
      platformOrder: activePlatformKeys,
    })
  }, [activePlatformKeys, customAccent, theme])

  const presetModified = useMemo(() => isSmartlinkPresetModified(theme), [theme])

  const previewLinks = useMemo(
    () => getOrderedSmartlinkLinks(platformLinks, previewTheme),
    [platformLinks, previewTheme],
  )

  const publicUrl = useMemo(() => {
    if (!slug.trim()) return data?.publicUrl ?? data?.publicPath ?? null
    return smartlinkPublicUrl(slug.trim())
  }, [data?.publicPath, data?.publicUrl, slug])

  const patchTheme = <K extends keyof SmartlinkTheme>(key: K, value: SmartlinkTheme[K]) => {
    setTheme((prev) => ({ ...prev, [key]: value }))
  }

  const applyPreset = (preset: SmartlinkPreset) => {
    const look = SMARTLINK_PRESET_LOOK[preset]
    setTheme((prev) => ({ ...prev, preset, ...look }))
  }

  const patchVisual = <K extends "bgStyle" | "buttonFormat" | "coverFormat" | "hoverEffect">(
    key: K,
    value: SmartlinkTheme[K],
  ) => {
    setTheme((prev) => {
      const next: SmartlinkTheme = { ...prev, [key]: value }
      // Мягкий дефолт при выборе форматов, где look обычно icons - без блокировки ручного list.
      if (key === "coverFormat" || key === "buttonFormat") {
        if (smartlinkForcesIcons(next.preset, next)) {
          next.platformLayout = "icons"
        }
      }
      return next
    })
  }

  const patchSocials = (partial: Partial<typeof socials>) => {
    setTheme((prev) => ({
      ...prev,
      socials: { ...(prev.socials ?? { ...DEFAULT_SMARTLINK_SOCIALS, items: [] }), ...partial },
    }))
  }

  const onAccentPick = (hex: string) => {
    const normalized = normalizeAccentHex(hex)
    if (!normalized) return
    setCustomAccent(normalized)
    patchTheme("accent", normalized)
  }

  const onAccentNone = () => {
    setCustomAccent("")
    patchTheme("accent", SMARTLINK_ACCENT_NONE)
  }

  const accentSwatchHex = resolveSmartlinkAccentHex(theme.accent, false)

  const movePlatform = (from: PlatformLinkKey, to: PlatformLinkKey) => {
    if (from === to) return
    const next = [...activePlatformKeys]
    const fromIdx = next.indexOf(from)
    const toIdx = next.indexOf(to)
    if (fromIdx < 0 || toIdx < 0) return
    next.splice(fromIdx, 1)
    next.splice(toIdx, 0, from)
    patchTheme("platformOrder", next)
  }

  const addPlatform = (key: PlatformLinkKey) => {
    setPlatformLinks((prev) => ({ ...prev, [key]: prev[key] || "https://" }))
    patchTheme("platformOrder", [...activePlatformKeys, key])
    setAddPlatformOpen(false)
  }

  const removePlatform = (key: PlatformLinkKey) => {
    setPlatformLinks((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    patchTheme(
      "platformOrder",
      activePlatformKeys.filter((k) => k !== key),
    )
  }

  const addSocial = (network: SmartlinkSocialKey) => {
    const items: SmartlinkSocialItem[] = [...socials.items, { network, url: "https://" }]
    patchSocials({ enabled: true, items })
    setAddSocialOpen(false)
  }

  const updateSocialUrl = (network: SmartlinkSocialKey, url: string) => {
    patchSocials({
      items: socials.items.map((item) => (item.network === network ? { ...item, url } : item)),
    })
  }

  const removeSocial = (network: SmartlinkSocialKey) => {
    patchSocials({ items: socials.items.filter((item) => item.network !== network) })
  }

  const addExtraLink = () => {
    const extra: SmartlinkExtraLink = {
      id: crypto.randomUUID().slice(0, 8),
      label: "Ссылка",
      url: "https://",
    }
    patchTheme("extraLinks", [...(theme.extraLinks ?? []), extra])
  }

  const updateExtraLink = (id: string, partial: Partial<SmartlinkExtraLink>) => {
    patchTheme(
      "extraLinks",
      (theme.extraLinks ?? []).map((item) => (item.id === id ? { ...item, ...partial } : item)),
    )
  }

  const removeExtraLink = (id: string) => {
    patchTheme(
      "extraLinks",
      (theme.extraLinks ?? []).filter((item) => item.id !== id),
    )
  }

  const buildThemePayload = () => {
    const accent =
      customAccent.trim() === "" && isSmartlinkAccentNone(theme.accent)
        ? SMARTLINK_ACCENT_NONE
        : normalizeSmartlinkAccent(customAccent) ?? theme.accent
    return {
      ...theme,
      accent,
      platformOrder: activePlatformKeys,
      socials: {
        ...socials,
        items: socials.items.filter((i) => i.url.trim() && i.url !== "https://"),
      },
      extraLinks: (theme.extraLinks ?? []).filter(
        (i) => i.label.trim() && i.url.trim() && i.url !== "https://",
      ),
    }
  }

  const cleanedPlatformLinks = () =>
    normalizePlatformLinks(
      Object.fromEntries(
        Object.entries(platformLinks).filter(([, url]) => {
          const t = (url ?? "").trim()
          return t.length > 0 && t !== "https://" && t !== "http://"
        }),
      ) as PlatformLinks,
    )

  const onSave = async () => {
    if (!data) return
    setSaving(true)
    try {
      const cleanedLinks = cleanedPlatformLinks()
      const themePayload = buildThemePayload()

      if (isTools) {
        const res = await fetch(`/api/cabinet/tools/smartlinks/${smartlinkId}`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isExternal ? { title: title.trim(), artistName: artist.trim() } : {}),
            slug: slug.trim() || undefined,
            platformLinks: cleanedLinks,
            theme: themePayload,
          }),
        })
        const raw = (await res.json()) as ToolsSmartlinkApiRaw & { error?: string }
        if (!res.ok) {
          toast.error(raw.error || "Не удалось сохранить")
          return
        }
        const json = mapToolsPayload(raw)
        setData(json)
        setTitle(json.title)
        setArtist(json.artist)
        const nextTheme = parseSmartlinkTheme(json.theme)
        setTheme(nextTheme)
        setPlatformLinks(normalizePlatformLinks(json.platformLinks))
        setSlug(json.smartlinkSlug ?? "")
        setCustomAccent(isSmartlinkAccentNone(nextTheme.accent) ? "" : nextTheme.accent)
        toast.success("Смартлинк сохранён")
        return
      }

      const res = await fetch(`/api/cabinet/smartlink/${releaseKey}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ensureSlug: true,
          smartlinkSlug: slug.trim() || undefined,
          platformLinks: cleanedLinks,
          smartlinkPublic: data.canEnablePromo ? promoPublic : undefined,
          theme: themePayload,
        }),
      })
      const json = (await res.json()) as SmartlinkApiPayload & { error?: string }
      if (!res.ok) {
        toast.error(json.error || "Не удалось сохранить")
        return
      }
      setData(json)
      setTitle(json.title)
      setArtist(json.artist)
      const nextTheme = parseSmartlinkTheme(json.theme)
      setTheme(nextTheme)
      setPlatformLinks(normalizePlatformLinks(json.platformLinks))
      setSlug(json.smartlinkSlug ?? "")
      setCustomAccent(isSmartlinkAccentNone(nextTheme.accent) ? "" : nextTheme.accent)
      setPromoPublic(Boolean(json.smartlinkPublic))
      toast.success("Смартлинк сохранён")
    } catch {
      toast.error("Не удалось сохранить")
    } finally {
      setSaving(false)
    }
  }

  const uploadToolsCover = async (file: File | null) => {
    if (!file || !isExternal || coverUploading) return
    setCoverUploading(true)
    try {
      const { compressImageForToolCover, compressedCoverToFile } = await import(
        "@/lib/client-compress-image"
      )
      const compressed = await compressImageForToolCover(file)
      const fd = new FormData()
      fd.set("file", compressedCoverToFile(compressed))
      const res = await fetch(`/api/cabinet/tools/smartlinks/${smartlinkId}/cover`, {
        method: "POST",
        credentials: "include",
        body: fd,
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast.error(json.error || "Не удалось загрузить обложку")
        return
      }
      toast.success("Обложка загружена")
      setCoverTick((n) => n + 1)
      await load({ silent: true })
    } catch {
      toast.error("Не удалось обработать обложку")
    } finally {
      setCoverUploading(false)
    }
  }

  const uploadToolsAudio = async (file: File | null) => {
    if (!file || !isExternal || audioUploading || saving) return
    const startSec = theme.previewAudioStartSec
    setAudioUploading(true)
    setAudioUploadPercent(0)
    setAudioUploadName(file.name)

    try {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        const fd = new FormData()
        fd.set("file", file)
        fd.set("startSec", String(startSec))

        xhr.upload.addEventListener("progress", (event) => {
          if (!event.lengthComputable) return
          setAudioUploadPercent(Math.min(99, Math.round((event.loaded / event.total) * 100)))
        })

        xhr.addEventListener("load", () => {
          let json: { error?: string } = {}
          try {
            json = JSON.parse(xhr.responseText) as { error?: string }
          } catch {
            /* ignore */
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            setAudioUploadPercent(100)
            resolve()
            return
          }
          reject(new Error(json.error || "Не удалось загрузить аудио"))
        })
        xhr.addEventListener("error", () => reject(new Error("Ошибка сети при загрузке")))
        xhr.addEventListener("abort", () => reject(new Error("Загрузка отменена")))

        xhr.open("POST", `/api/cabinet/tools/smartlinks/${encodeURIComponent(smartlinkId)}/audio`)
        xhr.withCredentials = true
        xhr.send(fd)
      })
      toast.success("Отрывок загружен")
      setAudioTick((n) => n + 1)
      const audio = { previewAudioEnabled: true, previewAudioStartSec: startSec }
      setData(prev => prev && ({
        ...prev, hasPreviewAudio: true, uploadedClip: true, theme: { ...prev.theme, ...audio },
        previewAudioUrl: `/api/cabinet/tools/smartlinks/${encodeURIComponent(smartlinkId)}/audio`,
      }))
      setTheme(prev => ({ ...prev, ...audio }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось загрузить аудио")
    } finally {
      setAudioUploading(false)
      setAudioUploadPercent(0)
      setAudioUploadName(null)
    }
  }

  const payToolsSmartlink = async () => {
    if (!isExternal || !data?.needsPayment || price == null || paying || !data.coverUrl) return
    setPaying(true)
    try {
      const res = await walletRequest("/api/cabinet/payments/tools-smartlink/create", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          smartlinkId,
          ...couponPaymentPayload(price > 0 && applyCoupon, couponPreview, price),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast.error(json.error || "Не удалось оплатить")
        return
      }
      toast.success("Смартлинк активирован")
      await refreshSession()
      void load()
    } finally {
      setPaying(false)
    }
  }

  const onCopy = async () => {
    if (!publicUrl) return
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied(true)
      toast.success("Ссылка скопирована")
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error("Не удалось скопировать")
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-16 text-center">
        <p className="text-muted-foreground">
          {isTools ? "Смартлинк не найден" : "Релиз не найден"}
        </p>
        <Button asChild variant="outline">
          <Link href={isTools ? "/cabinet/tools/smartlinks" : "/cabinet/distribution/music"}>
            {isTools ? "К списку смартлинков" : "К списку релизов"}
          </Link>
        </Button>
      </div>
    )
  }

  if (!isTools && data.eligible === false) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/cabinet/distribution/music/${releaseKey}`}>
            <ArrowLeft aria-hidden className="size-4" />К релизу
          </Link>
        </Button>
        <p className="text-sm text-muted-foreground">
          Смартлинк доступен для релизов на модерации, отправленных на площадки или уже выпущенных.
        </p>
        {data.smartlinkSlug && (
          <Link href={`/cabinet/distribution/music/${releaseKey}/smartlink/analytics`} className="text-sm underline">
            Статистика смартлинка
          </Link>
        )}
      </div>
    )
  }

  const price = data.priceRub
  const amountDue = price && applyCoupon && couponPreview ? couponPreview.finalAmountRub : price
  const balance = user?.walletBalance ?? 0
  const previewCoverUrl = data.coverUrl
    ? `${data.coverUrl}${data.coverUrl.includes("?") ? "&" : "?"}t=${coverTick}`
    : null
  const previewStartField = (
    <div className="flex flex-wrap items-center gap-2">
      <Label className="text-sm" htmlFor="smartlink-preview-start">
        Начало отрывка, сек
      </Label>
      <Input
        id="smartlink-preview-start"
        type="number"
        min={0}
        max={SMARTLINK_PREVIEW_AUDIO_START_MAX}
        step={1}
        value={theme.previewAudioStartSec}
        onChange={(e) => {
          const raw = e.target.value
          if (raw === "") {
            patchTheme("previewAudioStartSec", 0)
            return
          }
          const n = Math.trunc(Number(raw))
          if (!Number.isFinite(n)) return
          patchTheme(
            "previewAudioStartSec",
            Math.min(SMARTLINK_PREVIEW_AUDIO_START_MAX, Math.max(0, n)),
          )
        }}
        disabled={audioUploading || saving}
        className="h-9 max-w-24 text-sm"
      />
    </div>
  )
  const canSetReleaseStart = !isExternal && !data.uploadedClip
  const changedStart = theme.previewAudioStartSec !== data.theme.previewAudioStartSec
  const previewAudioSrc =
    !changedStart && data.hasPreviewAudio && data.previewAudioUrl && theme.previewAudioEnabled
      ? `${data.previewAudioUrl}${data.previewAudioUrl.includes("?") ? "&" : "?"}start=${data.theme.previewAudioStartSec}&t=${audioTick}`
      : null
  const publicActiveLabel = data.isPublic
    ? data.smartlinkPublic && data.status !== "released"
      ? "Активна · промо"
      : "Активна"
    : null

  return (
    <div className="flex w-full max-w-none flex-col gap-3 lg:h-full lg:min-h-0 lg:overflow-hidden">
      <div className="sticky top-0 z-30 -mx-1 shrink-0 space-y-2 border-b border-border/50 bg-background/95 px-1 pb-2 backdrop-blur-md supports-[backdrop-filter]:bg-background/85 lg:static lg:border-0 lg:bg-transparent lg:pb-0 lg:backdrop-blur-none">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" asChild className="-ml-2 h-8 text-sm">
            <Link
              href={isTools ? "/cabinet/tools/smartlinks" : `/cabinet/distribution/music/${releaseKey}`}
            >
              <ArrowLeft className="mr-1 h-4 w-4" />
              {isTools ? "К смартлинкам" : "К релизу"}
            </Link>
          </Button>
          {publicActiveLabel ? (
            <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-950 dark:text-emerald-100">
              {publicActiveLabel}
            </span>
          ) : null}
          <Button variant="outline" size="sm" asChild className="ml-auto h-8 text-sm">
            <Link
              href={
                isTools
                  ? `/cabinet/tools/smartlinks/${smartlinkId}/analytics`
                  : `/cabinet/distribution/music/${releaseKey}/smartlink/analytics`
              }
            >
              <BarChart3 className="mr-1.5 h-4 w-4" />
              Аналитика
            </Link>
          </Button>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
          <div className="min-w-0 basis-full sm:flex-1">
            {isExternal ? (
              <div className="grid gap-1.5 sm:grid-cols-2">
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Название"
                  className="h-9 text-sm font-semibold"
                  aria-label="Название"
                />
                <Input
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  placeholder="Артист"
                  className="h-9 text-sm"
                  aria-label="Артист"
                />
              </div>
            ) : (
              <>
                <p className="truncate text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{artist}</span>
                  <span className="mx-1.5 text-muted-foreground/50">·</span>
                  <span className="font-semibold text-foreground">{title}</span>
                </p>
                <p className="text-xs text-muted-foreground">Бесплатно для этого релиза</p>
              </>
            )}
          </div>

          <div className="flex min-w-0 max-w-[min(100%,22rem)] flex-[1.2] items-center gap-1.5 sm:max-w-none">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5">
              <span className="shrink-0 text-xs text-muted-foreground sm:text-sm">/s/</span>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))}
                placeholder="my-release"
                className="h-9 border-0 px-0 text-sm shadow-none focus-visible:ring-0 sm:text-base"
                maxLength={20}
                aria-label="Адрес смартлинка"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              onClick={() => void onCopy()}
              disabled={!publicUrl}
            >
              {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
            </Button>
            {publicUrl ? (
              <Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" asChild>
                <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
            ) : null}
          </div>

          <Button
            onClick={() => void onSave()}
            disabled={saving || audioUploading}
            size="default"
            className="h-9 shrink-0 px-3 text-sm sm:px-4"
          >
            {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            <span className="hidden sm:inline">Сохранить</span>
          </Button>
        </div>
      </div>

      {isExternal && data.needsPayment ? (
        price == null || amountDue == null ? (
          <p role="alert" className="shrink-0 text-sm text-muted-foreground">
            Цена публикации сейчас недоступна. Вы можете сохранить черновик бесплатно.
          </p>
        ) : (
          <div className="flex shrink-0 flex-col gap-3 rounded-xl border border-border/70 bg-card/40 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">
                  Публикация на {TOOLS_SMARTLINK_ACTIVE_DAYS} дней
                </p>
                <p className="text-xs text-muted-foreground">
                  Черновик сохраняется бесплатно.
                  {amountDue > 0 ? ` На балансе ${balance.toLocaleString("ru-RU")} ₽.` : null}
                  {!data.coverUrl ? " Для публикации загрузите обложку." : null}
                </p>
              </div>
              <Button
                type="button"
                onClick={() => void payToolsSmartlink()}
                disabled={paying || saving || coverUploading || audioUploading || !data.coverUrl || balance < amountDue}
              >
                {paying ? <Spinner className="mr-2 h-4 w-4" /> : null}
                {amountDue === 0 ? "Опубликовать бесплатно" : `Опубликовать за ${amountDue.toLocaleString("ru-RU")} ₽`}
              </Button>
            </div>
            {price > 0 ? (
              <CabinetApplyCouponControl
                orderType="tools_smartlink"
                amountRub={price}
                applied={applyCoupon}
                onAppliedChange={onCouponAppliedChange}
                compact
              />
            ) : null}
          </div>
        )
      ) : null}

      {!isTools && data.canEnablePromo ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/40 px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium">Промо-смартлинк</p>
            <p className="text-xs text-muted-foreground">
              Открыть публичную страницу до официального релиза (модерация / площадки). Нужна обложка.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={promoPublic}
            aria-label="Включить промо-смартлинк"
            onClick={() => setPromoPublic((v) => !v)}
            className={cn(
              "relative h-7 w-12 shrink-0 rounded-full transition-colors",
              promoPublic ? "bg-primary" : "bg-muted",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-6 w-6 rounded-full bg-white transition-transform",
                promoPublic ? "left-[1.35rem]" : "left-0.5",
              )}
            />
          </button>
        </div>
      ) : null}

      {!isTools && !data.isPublic ? (
        <p className="shrink-0 text-xs text-muted-foreground">
          {data.canEnablePromo
            ? "Включите 'Промо-смартлинк' и сохраните - страница станет доступна по ссылке (нужна обложка)."
            : "Публичная страница откроется после релиза и обложки. Оформление можно настроить заранее."}
        </p>
      ) : null}

      <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:overflow-hidden">
        <div className="min-h-0 space-y-4 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          {isExternal ? (
            <EditorSection title="Обложка и отрывок">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm">Обложка (JPG/PNG/WebP)</Label>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={coverUploading}
                    onChange={(e) => {
                      void uploadToolsCover(e.target.files?.[0] ?? null)
                      e.target.value = ""
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-start"
                    disabled={coverUploading}
                    onClick={() => coverInputRef.current?.click()}
                  >
                    {coverUploading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    {coverUploading
                      ? "Сжимаем и загружаем…"
                      : data.coverUrl
                        ? "Заменить обложку"
                        : "Выбрать обложку"}
                  </Button>
                  <p
                    className={cn(
                      "text-xs",
                      data.coverUrl ? "text-emerald-400" : "text-muted-foreground"
                    )}
                  >
                    {data.coverUrl
                      ? "Обложка загружена - видна в превью справа"
                      : "Нужна для превью и публикации"}
                  </p>
                </div>
                <div className="space-y-2">
                  {previewStartField}
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept=".wav,.mp3,audio/wav,audio/mpeg"
                    className="hidden"
                    disabled={audioUploading}
                    onChange={(e) => {
                      void uploadToolsAudio(e.target.files?.[0] ?? null)
                      e.target.value = ""
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-start"
                    disabled={audioUploading || saving}
                    onClick={() => audioInputRef.current?.click()}
                  >
                    {audioUploading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    {audioUploading
                      ? "Загрузка…"
                      : data.hasPreviewAudio
                        ? "Заменить отрывок"
                        : "Выбрать WAV или MP3"}
                  </Button>
                  {audioUploading ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">
                          {audioUploadName ? audioUploadName : "Отправка файла…"}
                        </span>
                        <span className="shrink-0 tabular-nums font-medium text-foreground">
                          {audioUploadPercent}%
                        </span>
                      </div>
                      <Progress value={audioUploadPercent} className="h-1.5" />
                    </div>
                  ) : (
                    <p
                      className={cn(
                        "text-xs",
                        data.hasPreviewAudio && !changedStart ? "text-emerald-400" : "text-muted-foreground"
                      )}
                    >
                      {changedStart && data.uploadedClip
                        ? "Для нового отрывка выберите файл ещё раз"
                        : data.hasPreviewAudio && !changedStart
                          ? "MP3 сохранён отдельно от оригинала"
                          : `Выберите начало перед загрузкой. Сохраним только MP3 до ${SMARTLINK_PREVIEW_AUDIO_DURATION_SEC} секунд`}
                    </p>
                  )}
                </div>
              </div>
            </EditorSection>
          ) : null}

          <EditorSection title="Стиль">
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Шаблоны
                </p>
                <p className="mb-2 text-xs text-muted-foreground">
                  Стартовый набор настроек. Дальше меняйте фон, кнопки и обложку как угодно - шаблон
                  останется выбранным
                </p>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
                  {SMARTLINK_PRESETS.map((preset) => (
                    <PresetPickButton
                      key={preset}
                      preset={preset}
                      accent={accentSwatchHex}
                      active={theme.preset === preset}
                      modified={theme.preset === preset && presetModified}
                      onPick={() => applyPreset(preset)}
                    />
                  ))}
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {SMARTLINK_PRESET_META[theme.preset].label}
                </span>
                {presetModified ? (
                  <span className="text-primary"> · Изменён</span>
                ) : null}
                <span className="text-muted-foreground/80">
                  {" "}
                  - {SMARTLINK_PRESET_META[theme.preset].description}
                </span>
              </p>
              <div className="space-y-2">
                <Label className="text-sm">Акцент</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-label="Без акцента"
                    title="Без акцента"
                    onClick={onAccentNone}
                    className={cn(
                      "relative h-9 w-9 rounded-full border-2 bg-muted",
                      isSmartlinkAccentNone(theme.accent)
                        ? "border-primary"
                        : "border-transparent",
                    )}
                  >
                    <span
                      aria-hidden
                      className="absolute inset-[5px] rounded-full border border-muted-foreground/45"
                    />
                    <span
                      aria-hidden
                      className="absolute left-1/2 top-1/2 h-0.5 w-[68%] -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-full bg-muted-foreground/80"
                    />
                  </button>
                  {SMARTLINK_ACCENT_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Цвет ${hex}`}
                      onClick={() => onAccentPick(hex)}
                      className={cn(
                        "h-9 w-9 rounded-full border-2",
                        !isSmartlinkAccentNone(theme.accent) &&
                          theme.accent.toUpperCase() === hex
                          ? "border-primary"
                          : "border-transparent",
                      )}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <label
                    className="relative h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-full border-2 border-border shadow-inner"
                    title="Палитра цветов"
                    style={{
                      background:
                        "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
                    }}
                  >
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-[3px] rounded-full border border-black/20"
                      style={{
                        backgroundColor:
                          normalizeAccentHex(customAccent) ?? accentSwatchHex,
                      }}
                    />
                    <input
                      type="color"
                      aria-label="Выбрать цвет на палитре"
                      value={(normalizeAccentHex(customAccent) ?? accentSwatchHex).toLowerCase()}
                      onChange={(e) => onAccentPick(e.target.value)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                  <Input
                    value={customAccent}
                    placeholder="нет"
                    onChange={(e) => {
                      const value = e.target.value
                      setCustomAccent(value)
                      if (value.trim() === "") {
                        patchTheme("accent", SMARTLINK_ACCENT_NONE)
                        return
                      }
                      const normalized = normalizeAccentHex(value)
                      if (normalized) patchTheme("accent", normalized)
                    }}
                    className="h-9 w-[110px] font-mono text-sm"
                    maxLength={7}
                  />
                </div>
              </div>
            </div>
          </EditorSection>

          <EditorSection title="Звук на странице" defaultOpen={false}>
            <Toggle
              checked={theme.previewAudioEnabled}
              onChange={(next) => {
                setTheme((prev) => {
                  const defaultStart =
                    typeof data?.defaultPreviewStartSec === "number"
                      ? data.defaultPreviewStartSec
                      : 0
                  return {
                    ...prev,
                    previewAudioEnabled: next,
                    previewAudioStartSec:
                      next && !data.hasPreviewAudio && prev.previewAudioStartSec === 0 && defaultStart > 0
                        ? defaultStart
                        : prev.previewAudioStartSec,
                  }
                })
              }}
              label="Воспроизводить отрывок при открытии"
            />
            {theme.previewAudioEnabled ? (
              <div className="space-y-2">
                {canSetReleaseStart && previewStartField}
                <p className="text-sm text-muted-foreground">
                  На странице звучит только отрывок до {SMARTLINK_PREVIEW_AUDIO_DURATION_SEC} секунд.
                  {" "}MP3 сохранится отдельно и останется доступным после переноса оригинала в архив.
                  {canSetReleaseStart && changedStart ? " Сохраните изменения, чтобы прослушать новый отрывок." : null}
                </p>
                {isExternal && !data.hasPreviewAudio ? (
                  <p className="text-sm text-amber-700 dark:text-amber-200">
                    Выберите начало отрывка и загрузите файл выше.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Смартлинк откроется без звука
              </p>
            )}
          </EditorSection>

          <EditorSection title="Площадки">
            <div className="space-y-1.5">
              {activePlatformKeys.map((key) => (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDragKey(key)}
                  onDragEnd={() => setDragKey(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragKey) movePlatform(dragKey, key)
                    setDragKey(null)
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border border-border bg-background/70 px-2 py-1.5",
                    dragKey === key && "opacity-50",
                  )}
                >
                  <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={PLATFORM_ICON_SRC[key]} alt="" className="h-6 w-6 shrink-0 rounded-[20%] object-contain" />
                  {key === "other" ? (
                    <Input
                      value={theme.otherLabel ?? ""}
                      onChange={(e) => patchTheme("otherLabel", e.target.value.slice(0, 40))}
                      placeholder="Название"
                      className="h-8 w-[7.5rem] shrink-0 text-sm"
                    />
                  ) : (
                    <span className="w-[7.5rem] shrink-0 truncate text-sm font-medium">
                      {platformLabel(key)}
                    </span>
                  )}
                  <Input
                    value={platformLinks[key] ?? ""}
                    onChange={(e) =>
                      setPlatformLinks((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    placeholder="https://"
                    className="h-8 min-w-0 flex-1 font-mono text-xs sm:text-sm"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    onClick={() => removePlatform(key)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>

            <div className="relative">
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full justify-start gap-2 text-sm hover:!scale-100 hover:!shadow-none active:!scale-100"
                onClick={() => setAddPlatformOpen((v) => !v)}
                disabled={availableToAdd.length === 0}
              >
                <Plus className="h-4 w-4" />
                Добавить площадку
              </Button>
              {addPlatformOpen ? (
                <div className="absolute z-20 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-border bg-popover p-1.5 shadow-lg">
                  {availableToAdd.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => addPlatform(p.key)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-accent"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={PLATFORM_ICON_SRC[p.key]} alt="" className="h-6 w-6 rounded-[20%] object-contain" />
                      {p.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="space-y-2.5 border-t border-border/60 pt-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">Доп. ссылки с произвольным названием</p>
                <Button type="button" variant="ghost" size="sm" className="h-9 text-sm" onClick={addExtraLink}>
                  <Plus className="mr-1 h-4 w-4" />
                  Ещё
                </Button>
              </div>
              {(theme.extraLinks ?? []).map((item) => (
                <div key={item.id} className="flex items-start gap-2.5 rounded-xl border border-border p-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={PLATFORM_ICON_SRC.other} alt="" className="mt-1.5 h-7 w-7" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Input
                      value={item.label}
                      onChange={(e) => updateExtraLink(item.id, { label: e.target.value.slice(0, 40) })}
                      className="h-9 text-sm"
                      placeholder="Название"
                    />
                    <Input
                      value={item.url}
                      onChange={(e) => updateExtraLink(item.id, { url: e.target.value })}
                      className="h-10 font-mono text-sm"
                      placeholder="https://"
                    />
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={() => removeExtraLink(item.id)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </EditorSection>

          <EditorSection
            title="Соцсети"
            defaultOpen={false}
            trailing={
              <button
                type="button"
                role="switch"
                aria-checked={socials.enabled}
                onClick={() => patchSocials({ enabled: !socials.enabled })}
                className={cn(
                  "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                  socials.enabled ? "bg-primary" : "bg-muted",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform",
                    socials.enabled ? "left-[1.35rem]" : "left-0.5",
                  )}
                />
              </button>
            }
          >
            {socials.enabled ? (
              <>
                <div className="space-y-2">
                  <Label className="text-sm">Расположение</Label>
                  <Segmented
                    value={socials.position}
                    options={["above", "below"] as const}
                    labels={{ above: "Сверху", below: "Снизу" }}
                    onChange={(next) => patchSocials({ position: next as SmartlinkSocialPosition })}
                    cols={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm">Оформление значков</Label>
                  <Segmented
                    value={socials.iconStyle}
                    options={SMARTLINK_SOCIAL_ICON_STYLES}
                    labels={SOCIAL_STYLE_LABELS}
                    onChange={(next) => patchSocials({ iconStyle: next })}
                    cols={3}
                  />
                </div>
                <div className="space-y-2.5">
                  {socials.items.map((item) => {
                    const meta = SMARTLINK_SOCIALS.find((s) => s.key === item.network)
                    return (
                      <div key={item.network} className="flex items-center gap-2.5 rounded-xl border border-border p-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={SOCIAL_ICON_SRC[item.network]} alt="" className="h-7 w-7 rounded-md" />
                        <Input
                          value={item.url}
                          onChange={(e) => updateSocialUrl(item.network, e.target.value)}
                          placeholder={`Ссылка · ${meta?.label ?? item.network}`}
                          className="h-10 font-mono text-sm"
                        />
                        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={() => removeSocial(item.network)}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    )
                  })}
                </div>
                <div className="relative">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full justify-start gap-2 text-sm hover:!scale-100 hover:!shadow-none active:!scale-100"
                    onClick={() => setAddSocialOpen((v) => !v)}
                    disabled={availableSocials.length === 0}
                  >
                    <Plus className="h-4 w-4" />
                    Добавить соцсеть
                  </Button>
                  {addSocialOpen ? (
                    <div className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-lg">
                      {availableSocials.map((s) => (
                        <button
                          key={s.key}
                          type="button"
                          onClick={() => addSocial(s.key)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-accent"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={SOCIAL_ICON_SRC[s.key]} alt="" className="h-6 w-6 rounded-md" />
                          {s.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Включите, чтобы добавить Telegram, TikTok и другие сети.</p>
            )}
          </EditorSection>

          <EditorSection title="Детали">
            <div className="space-y-2">
              <DetailFold title="Фон" value={SMARTLINK_BG_STYLE_META[theme.bgStyle].label}>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {SMARTLINK_BG_STYLES.map((bg) => {
                    const meta = SMARTLINK_BG_STYLE_META[bg]
                    const active = theme.bgStyle === bg
                    return (
                      <button
                        key={bg}
                        type="button"
                        title={meta.description}
                        aria-pressed={active}
                        onClick={() => patchVisual("bgStyle", bg)}
                        className={cn(
                          "relative rounded-lg border px-2 py-2 text-center text-[11px] font-medium leading-tight transition-all",
                          active
                            ? "border-primary bg-primary/20 text-primary shadow-[0_0_0_2px_var(--primary)]"
                            : "border-border/80 bg-card/20 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        {active ? (
                          <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                            ✓
                          </span>
                        ) : null}
                        {meta.label}
                      </button>
                    )
                  })}
                </div>
              </DetailFold>

              <DetailFold
                title="Формат кнопок стримов"
                value={SMARTLINK_BUTTON_FORMAT_META[theme.buttonFormat].label}
              >
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {SMARTLINK_BUTTON_FORMATS.map((fmt) => {
                    const meta = SMARTLINK_BUTTON_FORMAT_META[fmt]
                    const active = theme.buttonFormat === fmt
                    return (
                      <button
                        key={fmt}
                        type="button"
                        title={meta.description}
                        aria-pressed={active}
                        onClick={() => patchVisual("buttonFormat", fmt)}
                        className={cn(
                          "relative rounded-lg border px-2 py-2 text-center text-[11px] font-medium leading-tight transition-all",
                          active
                            ? "border-primary bg-primary/20 text-primary shadow-[0_0_0_2px_var(--primary)]"
                            : "border-border/80 bg-card/20 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        {active ? (
                          <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                            ✓
                          </span>
                        ) : null}
                        {meta.label}
                      </button>
                    )
                  })}
                </div>
                {theme.buttonFormat === "default" ? (
                  <p className="text-xs text-muted-foreground">
                    "Обычные" - ниже можно выбрать плотные / контур / стекло.
                  </p>
                ) : null}
              </DetailFold>

              <DetailFold
                title="Формат обложки"
                value={SMARTLINK_COVER_FORMAT_META[theme.coverFormat].label}
              >
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-3">
                  {SMARTLINK_COVER_FORMATS.map((fmt) => {
                    const meta = SMARTLINK_COVER_FORMAT_META[fmt]
                    const active = theme.coverFormat === fmt
                    return (
                      <button
                        key={fmt}
                        type="button"
                        title={meta.description}
                        aria-pressed={active}
                        onClick={() => patchVisual("coverFormat", fmt)}
                        className={cn(
                          "relative rounded-lg border px-2 py-2 text-center text-[11px] font-medium leading-tight transition-all",
                          active
                            ? "border-primary bg-primary/20 text-primary shadow-[0_0_0_2px_var(--primary)]"
                            : "border-border/80 bg-card/20 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        {active ? (
                          <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                            ✓
                          </span>
                        ) : null}
                        {meta.label}
                      </button>
                    )
                  })}
                </div>
              </DetailFold>

              <DetailFold
                title="Эффект наведения"
                value={SMARTLINK_HOVER_EFFECT_META[theme.hoverEffect].label}
              >
                <Segmented
                  value={theme.hoverEffect}
                  options={SMARTLINK_HOVER_EFFECTS}
                  labels={{
                    none: SMARTLINK_HOVER_EFFECT_META.none.label,
                    paperTearV: SMARTLINK_HOVER_EFFECT_META.paperTearV.label,
                    paperTearH: SMARTLINK_HOVER_EFFECT_META.paperTearH.label,
                  }}
                  onChange={(next) => patchVisual("hoverEffect", next as SmartlinkHoverEffect)}
                  cols={3}
                />
              </DetailFold>

              <DetailFold title="Стиль кнопок" value={BUTTON_LABELS[theme.buttons]}>
                <Segmented
                  value={theme.buttons}
                  options={SMARTLINK_BUTTON_STYLES}
                  labels={BUTTON_LABELS}
                  onChange={(next) => patchTheme("buttons", next)}
                  cols={5}
                  disabled={theme.buttonFormat !== "default"}
                />
                {theme.buttonFormat !== "default" ? (
                  <p className="text-xs text-muted-foreground">
                    Стиль плотные/контур доступен при формате "Обычные". Сейчас:{" "}
                    {SMARTLINK_BUTTON_FORMAT_META[theme.buttonFormat].label}.
                  </p>
                ) : null}
              </DetailFold>

              <DetailFold title="Скругление обложки" value={COVER_LABELS[theme.cover]}>
                <Segmented
                  value={theme.cover}
                  options={SMARTLINK_COVER_SHAPES}
                  labels={COVER_LABELS}
                  onChange={(next) => patchTheme("cover", next)}
                  cols={3}
                  disabled={theme.coverFormat !== "default"}
                />
                {theme.coverFormat !== "default" ? (
                  <p className="text-xs text-muted-foreground">
                    Скругление задаёт формат обложки "
                    {SMARTLINK_COVER_FORMAT_META[theme.coverFormat].label}".
                  </p>
                ) : null}
              </DetailFold>

              <DetailFold
                title="Вид площадок"
                value={SMARTLINK_PLATFORM_LAYOUT_META[theme.platformLayout].label}
              >
                <Segmented
                  value={theme.platformLayout}
                  options={SMARTLINK_PLATFORM_LAYOUTS}
                  labels={{
                    list: SMARTLINK_PLATFORM_LAYOUT_META.list.label,
                    icons: SMARTLINK_PLATFORM_LAYOUT_META.icons.label,
                  }}
                  onChange={(next) => patchTheme("platformLayout", next as SmartlinkPlatformLayout)}
                  cols={2}
                />
              </DetailFold>

              <DetailFold title="Контур и тени">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Toggle
                    checked={theme.buttonBorder}
                    onChange={(next) => patchTheme("buttonBorder", next)}
                    label="Контур кнопок"
                  />
                  <Toggle
                    checked={theme.buttonShadow}
                    onChange={(next) => patchTheme("buttonShadow", next)}
                    label="Тень кнопок"
                  />
                  <Toggle
                    checked={theme.coverShadow}
                    onChange={(next) => patchTheme("coverShadow", next)}
                    label="Тень обложки"
                  />
                </div>
              </DetailFold>

              <DetailFold title="Шрифт" value={SMARTLINK_FONT_META[theme.font].label}>
                <Segmented
                  value={theme.font}
                  options={SMARTLINK_FONTS}
                  labels={{
                    sans: SMARTLINK_FONT_META.sans.label,
                    rounded: SMARTLINK_FONT_META.rounded.label,
                    serif: SMARTLINK_FONT_META.serif.label,
                    mono: SMARTLINK_FONT_META.mono.label,
                  }}
                  onChange={(next) => patchTheme("font", next as SmartlinkFont)}
                  cols={4}
                />
              </DetailFold>
            </div>
          </EditorSection>

          <EditorSection title="Анимация входа" defaultOpen={false}>
            <div className="flex flex-wrap gap-1.5">
              {SMARTLINK_ANIMATIONS.map((anim) => {
                const meta = SMARTLINK_ANIMATION_META[anim]
                const active = theme.animation === anim
                return (
                  <button
                    key={anim}
                    type="button"
                    onClick={() => patchTheme("animation", anim as SmartlinkAnimation)}
                    className={cn(
                      "rounded-full border px-3.5 py-2 text-sm font-medium",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    {meta.label}
                  </button>
                )
              })}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <Label className="text-sm">Скорость</Label>
                <span className="text-muted-foreground">{theme.animationSpeed}%</span>
              </div>
              <input
                type="range"
                min={SMARTLINK_ANIM_SPEED_MIN}
                max={SMARTLINK_ANIM_SPEED_MAX}
                step={1}
                value={theme.animationSpeed}
                onChange={(e) => patchTheme("animationSpeed", Number(e.target.value))}
                className="h-2 w-full accent-[var(--primary)]"
                disabled={theme.animation === "none"}
              />
            </div>
          </EditorSection>

          <EditorSection title="Пиксели рекламы" defaultOpen={false}>
            <p className="text-xs text-muted-foreground">
              Срабатывают только на публичной странице (не в превью). Указывайте ID из кабинета
              рекламной системы - произвольный код не принимается.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  {
                    key: "metaPixelId" as const,
                    label: "Meta Pixel",
                    placeholder: "123456789012345",
                    hint: "только цифры",
                  },
                  {
                    key: "gaMeasurementId" as const,
                    label: "Google Analytics 4",
                    placeholder: "G-XXXXXXXX",
                    hint: "G-...",
                  },
                  {
                    key: "googleAdsId" as const,
                    label: "Google Ads",
                    placeholder: "AW-123456789",
                    hint: "AW-...",
                  },
                  {
                    key: "gtmId" as const,
                    label: "Google Tag Manager",
                    placeholder: "GTM-XXXXXXX",
                    hint: "GTM-...",
                  },
                  {
                    key: "tiktokPixelId" as const,
                    label: "TikTok Pixel",
                    placeholder: "CXXXXXXXXXXXXXXX",
                    hint: "ID из Events Manager",
                  },
                  {
                    key: "yandexMetrikaId" as const,
                    label: "Яндекс.Метрика",
                    placeholder: "12345678",
                    hint: "номер счётчика",
                  },
                  {
                    key: "vkPixelId" as const,
                    label: "Пиксель ВКонтакте",
                    placeholder: "VK-RTRG-XXXXXX-XXXXX",
                    hint: "VK-RTRG-... или числовой ID",
                  },
                ] as const
              ).map((field) => {
                const value = theme.pixels?.[field.key] ?? ""
                return (
                  <div key={field.key} className="space-y-1.5">
                    <Label className="text-sm">{field.label}</Label>
                    <Input
                      value={value}
                      placeholder={field.placeholder}
                      className="h-9 font-mono text-sm"
                      onChange={(e) => {
                        const raw = e.target.value.trim()
                        setTheme((prev) => {
                          const nextPixels = { ...(prev.pixels ?? {}) }
                          if (!raw) {
                            delete nextPixels[field.key]
                          } else {
                            nextPixels[field.key] = raw
                          }
                          const hasAny = Object.values(nextPixels).some((v) => Boolean(v?.trim()))
                          return {
                            ...prev,
                            pixels: hasAny ? nextPixels : undefined,
                          }
                        })
                      }}
                    />
                    <p className="text-[11px] text-muted-foreground">{field.hint}</p>
                  </div>
                )
              })}
            </div>
          </EditorSection>
        </div>

        <aside className="shrink-0 lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:self-stretch">
          <div className="flex min-h-[560px] flex-col overflow-hidden rounded-[1.75rem] border border-border bg-black shadow-2xl ring-1 ring-white/10 lg:min-h-0 lg:flex-1 lg:overscroll-contain">
            <div className="flex shrink-0 items-center justify-center border-b border-white/10 py-2">
              <span className="h-1.5 w-12 rounded-full bg-white/20" />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {previewCoverUrl ? (
                <SmartlinkLanding
                  key={`${previewTheme.animation}-${previewTheme.animationSpeed}-${previewTheme.preset}-${previewTheme.platformLayout}-${coverTick}-${audioTick}-${theme.previewAudioEnabled}`}
                  title={title || "Название"}
                  artist={artist || "Артист"}
                  coverUrl={previewCoverUrl}
                  links={previewLinks}
                  theme={previewTheme}
                  preview
                  previewAudioSrc={previewAudioSrc}
                  className="min-h-full"
                />
              ) : (
                <div className="flex h-full min-h-[520px] items-center justify-center bg-[#111] px-6 text-center text-base text-white/60">
                  Нужна обложка для превью
                </div>
              )}
            </div>
          </div>
          <p className="mt-2.5 shrink-0 text-center text-xs text-muted-foreground">
            Превью · анимация перезапускается при смене
          </p>
        </aside>
      </div>
    </div>
  )
}

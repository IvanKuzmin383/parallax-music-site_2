"use client"

import { walletRequest } from "@/lib/cabinet/wallet-request"
import {
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ChevronDown,
  CircleHelp,
  Download,
  FileAudio,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
} from "lucide-react"
import { toast } from "sonner"
import { trackGoal } from "@/lib/analytics"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PageHeader } from "@/components/cabinet/shared/page-header"
import {
  CabinetApplyCouponControl,
  couponPaymentPayload,
  type ApplicableCouponPreview,
} from "@/components/cabinet/shared/cabinet-apply-coupon"
import { useCabinetSession } from "@/lib/cabinet/hooks/cabinet-session-provider"
import { MAX_CABINET_WAV_BYTES, cabinetWavMaxSizeError } from "@/lib/cabinet-wav-upload-limits"
import {
  applyPreset,
  applyPresetAmount,
  DEFAULT_MASTERING_PARAMS,
  isAiCleanPreset,
  isManualPreset,
  MANUAL_PRESET_ID,
  MASTERING_PRESETS,
  PRESET_NEUTRAL,
  patchTouchesTone,
  type DensityLevel,
  type LoudnessLevel,
  type MasteringParams,
  type SmoothLevel,
} from "@/lib/tools-mastering-params"
import { AI_CLEAN_LIMITS } from "@/lib/tools-mastering-spectral-clean"
import { runSpectralCleanOnBuffer } from "@/lib/tools-mastering-spectral-clean-run"
import {
  TOOLS_MASTERING_DOWNLOAD_PRICE_RUB,
  TOOLS_MASTERING_FILE_TTL_DAYS,
  type ToolsMasteringEntitlement,
} from "@/lib/tools-mastering-pricing"
import { LiveMasteringEngine, type AbMode } from "@/lib/tools-mastering-live"
import { silentMeterReading, type MeterReading } from "@/lib/tools-mastering-meter"
import { renderMasteredWav } from "@/lib/tools-mastering-render"
import { cn } from "@/lib/utils"

type EntitlementState = ToolsMasteringEntitlement | null
type LoadState = "idle" | "loading" | "ready" | "error"

function HintIcon({ label, tip }: { label: string; tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="inline-flex shrink-0 text-muted-foreground hover:text-foreground"
          aria-label={`Подсказка: ${label}`}
        >
          <CircleHelp className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-balance">
        {tip}
      </TooltipContent>
    </Tooltip>
  )
}

function LevelToggle<T extends string>({
  label,
  tip,
  value,
  options,
  onChange,
}: {
  label: string
  tip: string
  value: T
  options: Array<{ id: T; label: string }>
  onChange: (v: T) => void
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
          {label}
        </p>
        <HintIcon label={label} tip={tip} />
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className="grid gap-0.5 rounded-lg border border-border/70 bg-muted/25 p-0.5"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(opt.id)}
              className={cn(
                "rounded-md px-2 py-1.5 text-center text-xs font-medium transition-colors sm:text-[13px]",
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function clampStepped(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value))
  if (step <= 0) return clamped
  const stepped = Math.round((clamped - min) / step) * step + min
  const decimals = String(step).includes(".") ? String(step).split(".")[1]!.length : 0
  return Number(stepped.toFixed(decimals))
}

function formatKnobValue(value: number, unit?: string): string {
  const abs = Math.abs(value)
  const text =
    abs >= 100 ? value.toFixed(0) : abs >= 10 ? value.toFixed(1) : Number.isInteger(value) ? String(value) : value.toFixed(1)
  return `${text}${unit ?? ""}`
}

/** Flat rotary knob: drag vertically or use wheel / arrows. */
function RotaryKnob({
  label,
  tip,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  disabled = false,
}: {
  label: string
  tip: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (v: number) => void
  disabled?: boolean
}) {
  const dragRef = useRef<{ startY: number; startValue: number } | null>(null)
  const t = max === min ? 0 : (value - min) / (max - min)
  const clampedT = Math.min(1, Math.max(0, t))
  const angle = -135 + clampedT * 270
  const arcR = 38
  const arcLen = 270 * (Math.PI / 180) * arcR

  const applyFromDeltaY = (deltaY: number, startValue: number) => {
    if (disabled) return
    const range = max - min
    const next = startValue - (deltaY / 110) * range
    onChange(clampStepped(next, min, max, step))
  }

  return (
    <div
      className={cn(
        "flex w-[4.75rem] flex-col items-center gap-1.5 sm:w-[5.25rem]",
        disabled && "pointer-events-none opacity-45",
      )}
    >
      <p className="tabular-nums text-[13px] font-semibold leading-none text-foreground">
        {formatKnobValue(value, unit)}
      </p>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatKnobValue(value, unit)}
        className="relative h-16 w-16 cursor-ns-resize touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:h-[4.25rem] sm:w-[4.25rem]"
        onPointerDown={(e) => {
          if (disabled) return
          e.preventDefault()
          ;(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)
          dragRef.current = { startY: e.clientY, startValue: value }
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return
          applyFromDeltaY(e.clientY - dragRef.current.startY, dragRef.current.startValue)
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
        onPointerCancel={() => {
          dragRef.current = null
        }}
        onWheel={(e) => {
          if (disabled) return
          e.preventDefault()
          const dir = e.deltaY > 0 ? -1 : 1
          onChange(clampStepped(value + dir * step, min, max, step))
        }}
        onKeyDown={(e) => {
          if (disabled) return
          if (e.key === "ArrowUp" || e.key === "ArrowRight") {
            e.preventDefault()
            onChange(clampStepped(value + step, min, max, step))
          } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
            e.preventDefault()
            onChange(clampStepped(value - step, min, max, step))
          } else if (e.key === "Home") {
            e.preventDefault()
            onChange(min)
          } else if (e.key === "End") {
            e.preventDefault()
            onChange(max)
          }
        }}
      >
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <circle
            cx="50"
            cy="50"
            r="44"
            fill="var(--muted)"
            fillOpacity="0.35"
            stroke="var(--border)"
            strokeWidth="1.5"
          />
          <circle
            cx="50"
            cy="50"
            r={arcR}
            fill="none"
            stroke="var(--border)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${arcLen} ${2 * Math.PI * arcR}`}
            transform="rotate(135 50 50)"
          />
          <circle
            cx="50"
            cy="50"
            r={arcR}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${clampedT * arcLen} ${2 * Math.PI * arcR}`}
            transform="rotate(135 50 50)"
          />
          <circle cx="50" cy="50" r="28" fill="var(--card)" stroke="var(--border)" strokeWidth="1" />
          <g transform={`rotate(${angle} 50 50)`}>
            <rect x="48.5" y="20" width="3" height="14" rx="1.5" fill="var(--foreground)" />
            <circle cx="50" cy="50" r="3.5" fill="var(--foreground)" fillOpacity="0.85" />
          </g>
        </svg>
      </div>
      <div className="flex items-center justify-center gap-1 text-center">
        <span className="text-[12px] font-medium leading-tight text-foreground/85">{label}</span>
        <HintIcon label={label} tip={tip} />
      </div>
    </div>
  )
}

function KnobGroup({
  title,
  hint,
  onReset,
  children,
}: {
  title: string
  hint: string
  onReset?: () => void
  children: ReactNode
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card/40 p-3 sm:p-4">
      <div className="mb-3 flex items-center gap-1.5 border-b border-border/50 pb-2">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {title}
        </p>
        <HintIcon label={title} tip={hint} />
        {onReset ? (
          <button
            type="button"
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            onClick={onReset}
            aria-label={`Сбросить: ${title}`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Сброс</span>
          </button>
        ) : null}
      </div>
      <div className="flex w-full flex-wrap justify-center gap-x-3 gap-y-4 sm:justify-start sm:gap-x-4">
        {children}
      </div>
    </div>
  )
}

function ParamSlider({
  label,
  tip,
  value,
  min,
  max,
  step,
  unit,
  disabled = false,
  onChange,
}: {
  label: string
  tip: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  disabled?: boolean
  onChange: (v: number) => void
}) {
  return (
    <div className={cn("w-full space-y-1.5", disabled && "pointer-events-none opacity-45")}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-foreground/85">
          {label}
          <HintIcon label={label} tip={tip} />
        </span>
        <span className="tabular-nums text-[13px] font-semibold text-foreground">
          {formatKnobValue(value, unit)}
        </span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={label}
        onValueChange={(v) => onChange(v[0] ?? value)}
      />
    </div>
  )
}

function HintCheckbox({
  label,
  tip,
  checked,
  onCheckedChange,
}: {
  label: string
  tip: string
  checked: boolean
  onCheckedChange: (v: boolean) => void
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} />
      <span className="inline-flex items-center gap-1.5">
        {label}
        <HintIcon label={label} tip={tip} />
      </span>
    </label>
  )
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00"
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, "0")}`
}

function formatSampleRate(hz: number | null): string | null {
  if (!hz || !Number.isFinite(hz) || hz <= 0) return null
  const khz = hz / 1000
  const label = Number.isInteger(khz)
    ? `${khz}`
    : khz.toLocaleString("ru-RU", { maximumFractionDigits: 1 })
  return `${label} кГц`
}

function TransportMeters({ reading, live }: { reading: MeterReading; live: boolean }) {
  const tpHot = live && reading.truePeakDb > -1
  const lufsText =
    live && reading.lufs > -69
      ? reading.lufs.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      : "-"
  const tpText =
    live && reading.truePeakDb > -69
      ? `${reading.truePeakDb > 0 ? "+" : ""}${reading.truePeakDb.toLocaleString("ru-RU", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })}`
      : "-"
  return (
    <div className="flex w-full shrink-0 items-start gap-4 sm:w-[150px]">
      <div className="min-w-0 flex-1 space-y-0.5">
        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          LUFS
          <HintIcon
            label="LUFS"
            tip="Моментальная громкость (примерно как на стриминге). Ориентир Spotify/Apple - около -14 LUFS."
          />
        </span>
        <p className="tabular-nums text-sm font-semibold leading-none text-foreground">{lufsText}</p>
      </div>
      <div className="min-w-0 flex-1 space-y-0.5">
        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          TP
          <HintIcon
            label="TP"
            tip="True Peak (dBTP). Держите ниже -1 dBTP, чтобы на площадках не клиповало."
          />
        </span>
        <p
          className={cn(
            "tabular-nums text-sm font-semibold leading-none",
            tpHot ? "text-primary" : "text-foreground",
          )}
        >
          {tpText}
        </p>
      </div>
    </div>
  )
}

function ToolsMasteringInner() {
  const { user, refresh: refreshSession } = useCabinetSession()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const engineRef = useRef<LiveMasteringEngine | null>(null)
  const scrubbingRef = useRef(false)

  const [file, setFile] = useState<File | null>(null)
  const [sampleRateHz, setSampleRateHz] = useState<number | null>(null)
  const [params, setParams] = useState<MasteringParams>(DEFAULT_MASTERING_PARAMS)
  const [entitlement, setEntitlement] = useState<EntitlementState>(null)
  const [busy, setBusy] = useState(false)
  const [paying, setPaying] = useState(false)
  const [payDialogOpen, setPayDialogOpen] = useState(false)
  const [applyCoupon, setApplyCoupon] = useState(false)
  const [couponPreview, setCouponPreview] = useState<ApplicableCouponPreview | null>(null)
  const onCouponAppliedChange = useCallback(
    (next: boolean, preview: ApplicableCouponPreview | null) => {
      setApplyCoupon(next)
      setCouponPreview(preview)
    },
    []
  )
  const [error, setError] = useState<string | null>(null)
  const [renderPercent, setRenderPercent] = useState(0)
  const [renderLabel, setRenderLabel] = useState("")
  const renderAbortRef = useRef<AbortController | null>(null)
  // При потере ответа повторно отправляем ровно тот же WAV без нового рендера.
  const [pendingDownload, setPendingDownload] = useState<{
    file: File
    params: MasteringParams
    rendered: Awaited<ReturnType<typeof renderMasteredWav>>
  } | null>(null)
  const retryDownload = pendingDownload?.file === file && pendingDownload?.params === params
    ? pendingDownload.rendered : null

  const [loadState, setLoadState] = useState<LoadState>("idle")
  const [loadPercent, setLoadPercent] = useState(0)
  const [loadPhase, setLoadPhase] = useState("")
  const [cleanState, setCleanState] = useState<"idle" | "running" | "ready" | "error">("idle")
  const [cleanPercent, setCleanPercent] = useState(0)
  const [cleanLabel, setCleanLabel] = useState("")
  const [playing, setPlaying] = useState(false)
  const [abMode, setAbMode] = useState<AbMode>("B")
  const [playhead, setPlayhead] = useState(0)
  const [duration, setDuration] = useState(0)
  const [meter, setMeter] = useState<MeterReading>(() => silentMeterReading())
  const [presetsOpen, setPresetsOpen] = useState(true)
  const [fineTuneOpen, setFineTuneOpen] = useState(true)
  const meterFrameRef = useRef(0)
  const fileGenRef = useRef(0)
  const cleanAbortRef = useRef<AbortController | null>(null)
  const cleanedCacheRef = useRef<{ gen: number; buffer: AudioBuffer } | null>(null)
  const paramsRef = useRef(params)
  useLayoutEffect(() => {
    paramsRef.current = params
  }, [params])

  const walletBalance = user?.walletBalance ?? 0

  const refreshEntitlement = useCallback(async () => {
    try {
      const res = await fetch("/api/cabinet/tools/mastering/entitlement", { credentials: "include" })
      const data = (await res.json().catch(() => ({}))) as ToolsMasteringEntitlement & { error?: string }
      if (!res.ok) {
        setError(data.error || "Не удалось загрузить лимиты")
        return
      }
      setEntitlement(data)
      setError(null)
    } catch {
      setError("Не удалось загрузить лимиты")
    }
  }, [])

  useEffect(() => {
    void refreshEntitlement()
  }, [refreshEntitlement])

  useEffect(() => {
    const engine = new LiveMasteringEngine()
    engineRef.current = engine
    return () => {
      renderAbortRef.current?.abort()
      cleanAbortRef.current?.abort()
      void engine.dispose()
      engineRef.current = null
    }
  }, [])

  useEffect(() => {
    engineRef.current?.applyParams(params)
  }, [params])

  useEffect(() => {
    if (!playing) {
      setMeter(silentMeterReading())
      return
    }
    let raf = 0
    meterFrameRef.current = 0
    const tick = () => {
      const eng = engineRef.current
      if (eng) {
        if (!scrubbingRef.current) setPlayhead(eng.currentTime)
        if (!eng.isPlaying) {
          setPlaying(false)
        } else {
          meterFrameRef.current += 1
          if (meterFrameRef.current % 2 === 0) {
            setMeter(eng.getMeterReading())
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  const onPickFile = async (picked: File | null) => {
    if (!picked) return
    if (!/\.wav$/i.test(picked.name) && picked.type !== "audio/wav" && picked.type !== "audio/x-wav") {
      toast.error("Нужен файл WAV")
      return
    }
    if (picked.size > MAX_CABINET_WAV_BYTES) {
      toast.error(cabinetWavMaxSizeError())
      return
    }

    cleanAbortRef.current?.abort()
    fileGenRef.current += 1
    cleanedCacheRef.current = null
    setCleanState("idle")
    setCleanPercent(0)
    setCleanLabel("")

    setPendingDownload(null)
    setFile(picked)
    setSampleRateHz(null)
    setError(null)
    setPlaying(false)
    setPlayhead(0)
    setDuration(0)
    setLoadState("loading")
    setLoadPercent(0)
    setLoadPhase("Чтение файла…")

    try {
      const eng = engineRef.current
      if (!eng) throw new Error("Аудиодвижок не готов")
      eng.stop()
      await eng.loadFile(picked, (p) => {
        setLoadPercent(p.percent)
        if (p.phase === "reading") setLoadPhase("Чтение файла…")
        else if (p.phase === "decoding") setLoadPhase("Декодирование WAV…")
        else setLoadPhase("Готово к мастерингу")
      })
      eng.applyParams(params)
      setDuration(eng.duration)
      setSampleRateHz(eng.getSourceBuffer()?.sampleRate ?? null)
      setLoadState("ready")
      setLoadPercent(100)
      setLoadPhase("Готово к мастерингу")
      toast.success("Трек загружен и готов к мастерингу")
    } catch (e) {
      const message = e instanceof Error ? e.message : "Не удалось загрузить файл"
      setLoadState("error")
      setSampleRateHz(null)
      setError(message)
      toast.error(message)
    }
  }

  const runAiCleanPreview = useCallback(async () => {
    const eng = engineRef.current
    const source = eng?.getSourceBuffer()
    if (!eng || !source) return

    if (source.duration > AI_CLEAN_LIMITS.maxDurationSec) {
      const maxMin = Math.round(AI_CLEAN_LIMITS.maxDurationSec / 60)
      setCleanState("error")
      setCleanLabel("")
      setError(`Для очистки AI-трека максимум ${maxMin} мин. Обрежьте файл или выберите другой характер.`)
      toast.error(`Для очистки AI-трека максимум ${maxMin} мин`)
      return
    }

    const gen = fileGenRef.current
    const cached = cleanedCacheRef.current
    if (cached && cached.gen === gen) {
      eng.setProcessedBuffer(cached.buffer)
      eng.applyParams(paramsRef.current)
      setCleanState("ready")
      setCleanPercent(100)
      setCleanLabel("Очистка готова")
      return
    }

    cleanAbortRef.current?.abort()
    const abort = new AbortController()
    cleanAbortRef.current = abort

    eng.pause()
    setPlaying(false)
    eng.setProcessedBuffer(null)
    setCleanState("running")
    setCleanPercent(0)
    setCleanLabel("Убираем песок…")
    setError(null)

    try {
      const cleaned = await runSpectralCleanOnBuffer(source, {
        signal: abort.signal,
        onProgress: (sp) => {
          setCleanPercent(Math.round(sp.ratio * 100))
          setCleanLabel(
            sp.phase === "profile"
              ? "Оценка шума…"
              : sp.phase === "mask"
                ? "Убираем песок…"
                : "Сборка сигнала…",
          )
        },
      })
      if (abort.signal.aborted || gen !== fileGenRef.current) return
      cleanedCacheRef.current = { gen, buffer: cleaned }
      eng.setProcessedBuffer(cleaned)
      eng.applyParams(paramsRef.current)
      setCleanState("ready")
      setCleanPercent(100)
      setCleanLabel("Очистка готова")
      toast.success("Очистка готова - в режиме B слышен финальный мастер")
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return
      if (gen !== fileGenRef.current) return
      const message = e instanceof Error ? e.message : "Ошибка спектральной очистки"
      setCleanState("error")
      setCleanLabel("")
      setError(message)
      toast.error(message)
    } finally {
      if (cleanAbortRef.current === abort) cleanAbortRef.current = null
    }
  }, [])

  useEffect(() => {
    if (loadState !== "ready" || !file) return

    if (!isAiCleanPreset(params.presetId)) {
      cleanAbortRef.current?.abort()
      engineRef.current?.setProcessedBuffer(null)
      setCleanState("idle")
      setCleanPercent(0)
      setCleanLabel("")
      return
    }

    void runAiCleanPreview()
  }, [params.presetId, file, loadState, runAiCleanPreview])

  const patchParams = (patch: Partial<MasteringParams>) => {
    setParams((prev) => {
      const next = { ...prev, ...patch }
      // Ручная правка тона снимает готовый характер - иначе интенсивность всё перетрёт.
      if (patchTouchesTone(patch) && !isManualPreset(prev.presetId)) {
        next.presetId = MANUAL_PRESET_ID
        next.presetAmount = 0
      }
      return next
    })
  }

  const togglePlay = async () => {
    const eng = engineRef.current
    if (!eng || loadState !== "ready") return
    if (isAiCleanPreset(params.presetId) && cleanState === "running") return
    if (isAiCleanPreset(params.presetId) && cleanState !== "ready") {
      toast.message("Дождитесь очистки - затем слушайте финальный мастер в режиме B")
      return
    }
    try {
      if (eng.isPlaying) {
        eng.pause()
        setPlaying(false)
        setPlayhead(eng.currentTime)
      } else {
        eng.applyParams(params)
        eng.setAbMode(abMode)
        await eng.play()
        setPlaying(true)
      }
    } catch {
      toast.error("Не удалось запустить воспроизведение")
    }
  }

  const toggleFromKeyboard = useEffectEvent(togglePlay)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== " ") return
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const target = e.target
      if (target instanceof HTMLElement) {
        const tag = target.tagName
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return
        }
      }
      e.preventDefault()
      if (!e.repeat) void toggleFromKeyboard()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const switchAb = (mode: AbMode) => {
    setAbMode(mode)
    engineRef.current?.setAbMode(mode)
  }

  const seekTo = async (seconds: number) => {
    const eng = engineRef.current
    if (!eng || loadState !== "ready" || duration <= 0) return
    if (isAiCleanPreset(params.presetId) && cleanState !== "ready") return
    try {
      await eng.seek(seconds)
      setPlayhead(eng.currentTime)
      setPlaying(eng.isPlaying)
    } catch {
      toast.error("Не удалось перемотать")
    }
  }

  const triggerBlobDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const startPaymentFromBalance = async () => {
    setPaying(true)
    try {
      const res = await walletRequest("/api/cabinet/payments/tools-mastering/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          payFromBalance: true,
          ...couponPaymentPayload(applyCoupon, couponPreview, downloadPriceRub),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        paid?: boolean
        error?: string
        walletBalance?: number
      }
      if (!res.ok || !data.paid) {
        toast.error(data.error || "Не удалось оплатить с баланса")
        return
      }
      toast.success("Оплата с баланса прошла - можно скачать мастер")
      setPayDialogOpen(false)
      await refreshEntitlement()
      await refreshSession({ silent: true })
    } catch {
      toast.error("Не удалось оплатить с баланса")
    } finally {
      setPaying(false)
    }
  }

  const handleDownload = async () => {
    if (!file || loadState !== "ready") {
      toast.error("Сначала загрузите WAV")
      return
    }
    if (!retryDownload && entitlement && !entitlement.canDownload) {
      setPayDialogOpen(true)
      return
    }

    const aiClean = isAiCleanPreset(params.presetId)
    if (aiClean && cleanState === "running") {
      toast.message("Дождитесь окончания очистки - затем скачайте то, что слышите в B")
      return
    }
    if (aiClean && cleanState !== "ready") {
      toast.error("Сначала дождитесь спектральной очистки для превью")
      return
    }
    if (aiClean && duration > AI_CLEAN_LIMITS.maxDurationSec) {
      const maxMin = Math.round(AI_CLEAN_LIMITS.maxDurationSec / 60)
      toast.error(`Для очистки AI-трека максимум ${maxMin} мин. Обрежьте файл или выберите другой характер.`)
      return
    }

    renderAbortRef.current?.abort()
    const abort = new AbortController()
    renderAbortRef.current = abort

    const eng = engineRef.current
    const sourceBuf = eng?.getSourceBuffer() ?? null
    const processBuf = eng?.getProcessBuffer() ?? null
    const preCleaned =
      aiClean && processBuf && sourceBuf && processBuf !== sourceBuf ? processBuf : null

    setBusy(true)
    setError(null)
    setRenderPercent(0)
    setRenderLabel(aiClean && preCleaned ? "Рендер мастера…" : aiClean ? "Подготовка очистки…" : "Рендер…")
    try {
      const rendered = retryDownload ?? await renderMasteredWav(file, params, {
        signal: abort.signal,
        preCleanedBuffer: preCleaned,
        onProgress: (p) => {
          setRenderPercent(Math.round(p.ratio * 100))
          setRenderLabel(p.label)
        },
      })

      if (abort.signal.aborted) throw new DOMException("Aborted", "AbortError")

      setRenderLabel("Сохранение на сервер…")
      setPendingDownload({ file, params, rendered })
      const form = new FormData()
      form.append("file", rendered.blob, rendered.fileName)
      form.append("fileName", rendered.fileName)

      const saveRes = await fetch("/api/cabinet/tools/mastering/files", {
        method: "POST",
        credentials: "include",
        body: form,
      }).catch(() => {
        throw new Error("Не удалось получить ответ сервера. Проверьте раздел «Заказы» или повторите сохранение WAV.")
      })
      const saveData = (await saveRes.json().catch(() => ({}))) as {
        error?: string
        code?: string
        entitlement?: ToolsMasteringEntitlement
        used?: string
        reused?: boolean
        file?: { id: string }
        ttlDays?: number
      }

      if (saveRes.status === 402) {
        setPendingDownload(null)
        if (saveData.entitlement) setEntitlement(saveData.entitlement)
        setPayDialogOpen(true)
        return
      }
      if (!saveRes.ok || !saveData.file) {
        throw new Error(saveData.error || "Не удалось сохранить мастер")
      }
      setPendingDownload(null)
      if (saveData.entitlement) setEntitlement(saveData.entitlement)
      triggerBlobDownload(rendered.blob, rendered.fileName)
      if (saveData.reused) {
        toast.success("Этот WAV уже есть в «Заказах». Повторного списания нет.")
        return
      }
      trackGoal(saveData.used === "free" ? "tool_free_used" : "tool_paid_used", { tool: "mastering" })

      const ttl = saveData.ttlDays ?? TOOLS_MASTERING_FILE_TTL_DAYS
      toast.success(
        saveData.used === "free"
          ? `Скачано. Копия ${ttl} дн. в разделе «Заказы»`
          : `Мастер сохранён на ${ttl} дн. - повторно скачать в «Заказах»`,
      )
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        toast.message("Рендер отменён")
        return
      }
      const message = e instanceof Error ? e.message : "Ошибка обработки"
      setError(message)
      toast.error(message)
    } finally {
      setBusy(false)
      setRenderPercent(0)
      setRenderLabel("")
      if (renderAbortRef.current === abort) renderAbortRef.current = null
    }
  }

  const aiCleanActive = isAiCleanPreset(params.presetId)
  const aiCleanBusy = aiCleanActive && cleanState === "running"
  const aiCleanPreviewReady = !aiCleanActive || cleanState === "ready"
  const playbackReady = loadState === "ready" && aiCleanPreviewReady && !aiCleanBusy

  const needsPurchase = Boolean(!retryDownload && entitlement && !entitlement.canDownload)
  const downloadPriceRub = entitlement?.priceRub ?? TOOLS_MASTERING_DOWNLOAD_PRICE_RUB
  const downloadLabel = (() => {
    if (retryDownload) return "Повторить сохранение WAV"
    const base = aiCleanActive ? "Скачать очищенный WAV" : "Скачать мастер"
    if (!entitlement) return base
    if (entitlement.freeAvailable) return `${base} бесплатно`
    if (needsPurchase) {
      return `Скачать · ${downloadPriceRub.toLocaleString("ru-RU")} ₽`
    }
    return base
  })()

  const sampleRateLabel = formatSampleRate(sampleRateHz)
  const fileMetaLabel = (() => {
    if (aiCleanBusy) return cleanLabel || "Очистка…"
    if (loadState === "loading") return loadPhase || "Загрузка…"
    if (loadState === "error") return "Ошибка загрузки"
    if (file && loadState === "ready") {
      return sampleRateLabel ? `WAV · ${sampleRateLabel}` : "WAV"
    }
    if (file) return "WAV"
    return "Выберите WAV"
  })()

  const abTip = aiCleanActive
    ? "Оригинал - исходник, Мастер - финальная версия после спектральной очистки. Крутилки меняют мастер сразу."
    : "Оригинал - исходник, Мастер - обработанная версия. Крутилки меняют мастер сразу."

  return (
    <div className="flex w-full min-w-0 max-w-none flex-col gap-4">
      <div className="space-y-2">
        <Link
          href="/cabinet/tools"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          К инструментам
        </Link>
        <PageHeader
          title="Онлайн-мастеринг"
          description="Загрузите трек, сравните оригинал и мастер, затем скачайте готовую версию"
          className="mb-0 items-center sm:mb-0 sm:items-center"
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 shrink-0 border-primary/45 bg-primary/10 text-primary hover:bg-primary/20 hover:text-primary"
            asChild
          >
            <Link href="/cabinet/design/mastering">
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              AI-мастеринг на заказ
            </Link>
          </Button>
        </PageHeader>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".wav,audio/wav,audio/x-wav"
        className="hidden"
        onChange={(e) => void onPickFile(e.target.files?.[0] ?? null)}
      />

      <div className="sticky top-0 z-20 w-full min-w-0 rounded-xl border border-border/70 bg-background/92 px-3 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-xl supports-[backdrop-filter]:bg-background/80 sm:px-4">
        <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
          {/* Файл */}
          <div className="flex w-full min-w-0 shrink-0 items-center gap-2.5 lg:w-[240px]">
            <button
              type="button"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => fileInputRef.current?.click()}
              aria-label={file ? "Заменить файл" : "Загрузить WAV"}
            >
              <FileAudio className="h-4 w-4" aria-hidden />
            </button>
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "truncate text-sm font-medium leading-tight",
                  playbackReady
                    ? "text-foreground"
                    : aiCleanBusy
                      ? "text-amber-700 [[data-cabinet-theme=dark]_&]:text-amber-300"
                      : "text-muted-foreground",
                )}
                title={file?.name}
              >
                {file?.name || "Файл не выбран"}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{fileMetaLabel}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => fileInputRef.current?.click()}
              aria-label={file ? "Заменить WAV" : "Выбрать WAV"}
            >
              {file ? <RefreshCw className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
            </Button>
          </div>

          <div className="hidden h-12 w-px shrink-0 bg-border lg:block" aria-hidden />

          {/* Плеер + A/B */}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-md border border-border bg-muted/30 p-0.5"
                role="group"
                aria-label="Сравнение оригинал и мастер"
              >
                <button
                  type="button"
                  className={cn(
                    "rounded px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    abMode === "A"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => switchAb("A")}
                  disabled={!playbackReady}
                >
                  A · Оригинал
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    abMode === "B"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => switchAb("B")}
                  disabled={!playbackReady}
                >
                  B · Мастер
                </button>
              </div>
              <HintIcon label="A/B" tip={abTip} />
            </div>

            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
                disabled={!playbackReady}
                aria-label={playing ? "Пауза" : "Воспроизвести"}
                onClick={() => void togglePlay()}
              >
                {playing ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5 translate-x-px" />
                )}
              </button>
              <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                {formatTime(playhead)}
              </span>
              <Slider
                value={[Math.min(playhead, duration || 0)]}
                min={0}
                max={duration > 0 ? duration : 1}
                step={0.01}
                disabled={!playbackReady || duration <= 0}
                aria-label="Позиция воспроизведения"
                className="min-w-0 flex-1"
                onValueChange={(value) => {
                  scrubbingRef.current = true
                  setPlayhead(value[0] ?? 0)
                }}
                onValueCommit={(value) => {
                  scrubbingRef.current = false
                  void seekTo(value[0] ?? 0)
                }}
              />
              <span className="w-8 shrink-0 text-[11px] tabular-nums text-muted-foreground">
                {formatTime(duration)}
              </span>
            </div>
          </div>

          <div className="hidden h-12 w-px shrink-0 bg-border lg:block" aria-hidden />

          {/* Метрики */}
          <TransportMeters reading={meter} live={playing && playbackReady} />

          {/* Скачать */}
          <div className="flex w-full shrink-0 flex-col gap-1.5 lg:w-[190px]">
            {busy && renderLabel ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span className="truncate">{renderLabel}</span>
                  <span className="tabular-nums">{renderPercent}%</span>
                </div>
                <Progress value={renderPercent} className="h-1.5" />
              </div>
            ) : aiCleanBusy ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span className="truncate">{cleanLabel || "Очистка…"}</span>
                  <span className="tabular-nums">{cleanPercent}%</span>
                </div>
                <Progress value={cleanPercent} className="h-1.5" />
              </div>
            ) : null}
            <Button
              type="button"
              size="sm"
              className="h-9 w-full shrink-0"
              onClick={() => {
                if (aiCleanActive && cleanState !== "ready") {
                  toast.message("Дождитесь очистки - потом оплатите и скачайте то, что слышите")
                  return
                }
                if (needsPurchase) {
                  setPayDialogOpen(true)
                  return
                }
                void handleDownload()
              }}
              disabled={
                paying ||
                busy ||
                !playbackReady ||
                (aiCleanActive && cleanState !== "ready")
              }
            >
              {busy || paying ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="mr-1.5 h-3.5 w-3.5" />
              )}
              {downloadLabel}
            </Button>
          </div>
        </div>

        {loadState === "loading" ? (
          <div className="mt-3 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{loadPhase}</span>
              <span className="tabular-nums">{loadPercent}%</span>
            </div>
            <Progress value={loadPercent} className="h-1" />
          </div>
        ) : null}

        {aiCleanBusy && !(busy && renderLabel) ? (
          <div className="mt-3 space-y-1 lg:hidden">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{cleanLabel || "Спектральная очистка…"}</span>
              <span className="tabular-nums">{cleanPercent}%</span>
            </div>
            <Progress value={cleanPercent} className="h-1" />
          </div>
        ) : null}

        {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        После оплаты мастер доступен для повторного скачивания в разделе{" "}
        <Link
          href="/cabinet/orders"
          className="text-foreground underline underline-offset-2 hover:text-primary"
        >
          Заказы
        </Link>{" "}
        в течение {TOOLS_MASTERING_FILE_TTL_DAYS} дней
      </p>

      <div className="min-w-0 space-y-3">
          <Collapsible open={presetsOpen} onOpenChange={setPresetsOpen}>
            <section className="rounded-lg border border-border bg-card/40">
              <div
                role="button"
                tabIndex={0}
                className="flex w-full cursor-pointer items-center gap-1.5 px-4 py-3 text-left hover:bg-muted/40"
                aria-expanded={presetsOpen}
                aria-label={
                  presetsOpen ? "Свернуть пресеты и уровни" : "Развернуть пресеты и уровни"
                }
                onClick={() => setPresetsOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setPresetsOpen((v) => !v)
                  }
                }}
              >
                <span className="text-sm font-medium">Пресеты и уровни</span>
                <span
                  className="inline-flex"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <HintIcon
                    label="Пресеты и уровни"
                    tip="Можно начать без характера и крутить настройки вручную, либо выбрать готовый стиль. Громкость и плотность - отдельно."
                  />
                </span>
                <ChevronDown
                  className={cn(
                    "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    presetsOpen && "rotate-180"
                  )}
                  aria-hidden
                />
              </div>
              <CollapsibleContent>
                <div className="space-y-4 border-t border-border px-4 py-4">
                  <p className="text-xs text-muted-foreground">
                    По умолчанию без характера - звук почти как исходник. Выберите стиль или доведите
                    крутилками ниже
                  </p>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <KnobGroup
                      title="Характер"
                      hint='Готовый стиль мастеринга. "Без характера" - ручной режим: тон не подменяется пресетом. Интенсивность работает только у готовых стилей.'
                      onReset={() =>
                        setParams((prev) => applyPreset(MANUAL_PRESET_ID, prev, 0))
                      }
                    >
                      <div className="flex w-full flex-col gap-3">
                        <div className="grid w-full grid-cols-2 gap-1.5">
                          {MASTERING_PRESETS.map((preset) => {
                            const active = params.presetId === preset.id
                            return (
                              <div
                                key={preset.id}
                                className={cn(
                                  "group relative flex min-h-[2.5rem] items-center gap-1 rounded-lg border px-2 py-1.5 transition-colors",
                                  active
                                    ? "border-primary/55 bg-primary/10"
                                    : "border-border/70 bg-background/35 hover:border-border hover:bg-muted/30",
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setParams((prev) =>
                                      applyPreset(
                                        preset.id,
                                        prev,
                                        isManualPreset(preset.id) ? 0 : prev.presetAmount || 100,
                                      ),
                                    )
                                  }
                                  className="absolute inset-0 rounded-lg"
                                  aria-pressed={active}
                                  aria-label={`Пресет ${preset.label}`}
                                />
                                <span
                                  className={cn(
                                    "pointer-events-none relative z-[1] flex-1 px-0.5 text-left text-[13px] font-medium leading-snug",
                                    active
                                      ? "text-foreground"
                                      : "text-muted-foreground group-hover:text-foreground",
                                  )}
                                >
                                  {preset.label}
                                </span>
                                <span className="relative z-[1] shrink-0">
                                  <HintIcon label={preset.label} tip={preset.hint} />
                                </span>
                              </div>
                            )
                          })}
                        </div>
                        <div className="space-y-1.5 border-t border-border/40 pt-3">
                          <ParamSlider
                            label="Интенсивность"
                            tip='Насколько сильно применён выбранный характер. В режиме "Без характера" не используется - крутите тонкую настройку.'
                            value={params.presetAmount}
                            min={0}
                            max={100}
                            step={1}
                            unit="%"
                            disabled={isManualPreset(params.presetId) || aiCleanActive}
                            onChange={(presetAmount) =>
                              setParams((prev) => applyPresetAmount(prev, presetAmount))
                            }
                          />
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            {isManualPreset(params.presetId)
                              ? "Характер выключен. Настраивайте EQ, компрессор и окрас вручную ниже."
                              : aiCleanActive
                                ? "Характер фиксирован. Спектральная очистка считается сразу для превью."
                                : "Подмешивание характера к нейтральной обработке."}
                          </p>
                        </div>
                        {aiCleanActive ? (
                          <div className="rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-[12px] leading-snug text-foreground/90">
                            <p className="font-medium">Очистка AI-фонограмм</p>
                            <p className="mt-1 text-muted-foreground">
                              Спектральный шаг считается в фоне сразу после выбора режима (до{" "}
                              {Math.round(AI_CLEAN_LIMITS.maxDurationSec / 60)} мин на длинных
                              треках). В режиме B слышен финальный мастер до оплаты и скачивания; A
                              - исходник. Автоматика может чуть задеть тихие детали - перед релизом
                              послушайте файл
                            </p>
                          </div>
                        ) : null}
                      </div>
                    </KnobGroup>

                    <KnobGroup
                      title="Уровни"
                      hint="Громкость (цель + подстройка), плотность динамики и сглаживание резкости."
                      onReset={() =>
                        patchParams({
                          loudness: DEFAULT_MASTERING_PARAMS.loudness,
                          density: DEFAULT_MASTERING_PARAMS.density,
                          smooth: DEFAULT_MASTERING_PARAMS.smooth,
                          outputGainDb: DEFAULT_MASTERING_PARAMS.outputGainDb,
                          magicMakeup: DEFAULT_MASTERING_PARAMS.magicMakeup,
                        })
                      }
                    >
                      <div className="flex w-full flex-col gap-3">
                        <LevelToggle<LoudnessLevel>
                          label="Громкость"
                          tip='Цель громкости мастера. При включённой автогромкости под эту цель подбирается уровень. Тише - спокойнее, Громче - ближе к стриминговому "громкому" звуку.'
                          value={params.loudness}
                          options={[
                            { id: "low", label: "Тише" },
                            { id: "med", label: "Норма" },
                            { id: "high", label: "Громче" },
                          ]}
                          onChange={(loudness) => patchParams({ loudness })}
                        />
                        <div className="space-y-2 rounded-lg border border-border/50 bg-muted/15 p-3">
                          <ParamSlider
                            label="Подстройка"
                            tip="Ручная добавка к громкости (дБ). Работает вместе с целью Тише/Норма/Громче и автогромкостью."
                            value={params.outputGainDb}
                            min={-12}
                            max={12}
                            step={0.5}
                            unit=" dB"
                            onChange={(outputGainDb) => patchParams({ outputGainDb })}
                          />
                          <HintCheckbox
                            label="Автогромкость"
                            tip="Подгоняет уровень под выбранную цель (Тише / Норма / Громче), чтобы разные треки звучали похоже по силе. Подстройка добавляется сверху."
                            checked={params.magicMakeup}
                            onCheckedChange={(magicMakeup) => patchParams({ magicMakeup })}
                          />
                        </div>
                        <LevelToggle<DensityLevel>
                          label="Плотность"
                          tip='Насколько сильно сжимается динамика. Выше - трек ровнее и "плотнее", ниже - больше живых пиков и тихих мест. Не путать с громкостью.'
                          value={params.density}
                          options={[
                            { id: "low", label: "Легче" },
                            { id: "med", label: "Норма" },
                            { id: "high", label: "Плотнее" },
                          ]}
                          onChange={(density) => patchParams({ density })}
                        />
                        <LevelToggle<SmoothLevel>
                          label="Сглаживание"
                          tip='Приглушает резкую середину и яркий верх (свист, "с/ч"). В скачанном файле дополнительно чуть тише шипение в паузах.'
                          value={params.smooth}
                          options={[
                            { id: "off", label: "Выкл" },
                            { id: "low", label: "Лёгкое" },
                            { id: "med", label: "Норма" },
                            { id: "high", label: "Сильное" },
                          ]}
                          onChange={(smooth) => patchParams({ smooth })}
                        />
                      </div>
                    </KnobGroup>
                  </div>
                </div>
              </CollapsibleContent>
            </section>
          </Collapsible>

          <Collapsible open={fineTuneOpen} onOpenChange={setFineTuneOpen}>
            <section className="rounded-lg border border-border bg-card/40">
              <div
                role="button"
                tabIndex={0}
                className="flex w-full cursor-pointer items-center gap-1.5 px-4 py-3 text-left hover:bg-muted/40"
                aria-expanded={fineTuneOpen}
                aria-label={
                  fineTuneOpen ? "Свернуть тонкую настройку" : "Развернуть тонкую настройку"
                }
                onClick={() => setFineTuneOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setFineTuneOpen((v) => !v)
                  }
                }}
              >
                <span className="text-sm font-medium">Тонкая настройка</span>
                <span
                  className="inline-flex"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <HintIcon
                    label="Тонкая настройка"
                    tip='Ручная доводка звука. Любая правка тона переключает характер в "Без характера", чтобы пресет не перетёр ваши настройки.'
                  />
                </span>
                <ChevronDown
                  className={cn(
                    "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    fineTuneOpen && "rotate-180"
                  )}
                  aria-hidden
                />
              </div>
              <CollapsibleContent>
                <div className="space-y-4 border-t border-border px-4 py-4">
                  <p className="text-xs text-muted-foreground">
                    Тяните крутилки вверх/вниз или крутите колесом мыши. В режиме "Без характера"
                    здесь основной контроль звука: тон, динамика, окрас, лимитер
                  </p>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <KnobGroup
                      title="Тон / EQ"
                      hint="Баланс частот: обрезка гула, низ, середина и яркость верха."
                      onReset={() =>
                        patchParams({
                          hpfHz: PRESET_NEUTRAL.hpfHz,
                          lfShelfDb: PRESET_NEUTRAL.lfShelfDb,
                          mfPeakDb: PRESET_NEUTRAL.mfPeakDb,
                          hfShelfDb: PRESET_NEUTRAL.hfShelfDb,
                        })
                      }
                    >
                      <RotaryKnob
                        label="Обрезка низа"
                        tip='Убирает лишний гул и шум ниже выбранной частоты. Чуть выше - чище низ, но можно потерять "тело" баса.'
                        value={params.hpfHz}
                        min={20}
                        max={120}
                        step={1}
                        unit=" Hz"
                        onChange={(hpfHz) => patchParams({ hpfHz })}
                      />
                      <RotaryKnob
                        label="Низ"
                        tip='Поднимает или опускает бас и "тело" трека. В плюс - мощнее низ, в минус - легче и суше.'
                        value={params.lfShelfDb}
                        min={-6}
                        max={6}
                        step={0.1}
                        unit=" dB"
                        onChange={(lfShelfDb) => patchParams({ lfShelfDb })}
                      />
                      <RotaryKnob
                        label="Середина"
                        tip="Акцент на голосе и основных инструментах. В плюс - плотнее и ближе, в минус - мягче и дальше."
                        value={params.mfPeakDb}
                        min={-6}
                        max={6}
                        step={0.1}
                        unit=" dB"
                        onChange={(mfPeakDb) => patchParams({ mfPeakDb })}
                      />
                      <RotaryKnob
                        label="Верх"
                        tip="Яркость и воздух. В плюс - звонче и детальнее, в минус - теплее и спокойнее."
                        value={params.hfShelfDb}
                        min={-6}
                        max={6}
                        step={0.1}
                        unit=" dB"
                        onChange={(hfShelfDb) => patchParams({ hfShelfDb })}
                      />
                    </KnobGroup>

                    <KnobGroup
                      title="Динамика"
                      hint='Компрессор: порог, сила, атака и восстановление - как громкость "прижимается".'
                      onReset={() =>
                        patchParams({
                          thresholdDb: PRESET_NEUTRAL.thresholdDb,
                          ratio: PRESET_NEUTRAL.ratio,
                          attackMs: PRESET_NEUTRAL.attackMs,
                          releaseMs: PRESET_NEUTRAL.releaseMs,
                        })
                      }
                    >
                      <RotaryKnob
                        label="Порог"
                        tip="С какого уровня включается компрессор. Ниже (например -20) - сильнее выравнивает громкость."
                        value={params.thresholdDb}
                        min={-40}
                        max={0}
                        step={0.5}
                        unit=" dB"
                        onChange={(thresholdDb) => patchParams({ thresholdDb })}
                      />
                      <RotaryKnob
                        label="Сила"
                        tip='Насколько сильно прижимаются громкие моменты. Выше - ровнее и плотнее, но меньше "живости".'
                        value={params.ratio}
                        min={1.1}
                        max={10}
                        step={0.1}
                        onChange={(ratio) => patchParams({ ratio })}
                      />
                      <RotaryKnob
                        label="Атака"
                        tip="Как быстро срабатывает сжатие. Быстрее - плотнее и контролируемее, медленнее - больше остроты атак."
                        value={params.attackMs}
                        min={1}
                        max={100}
                        step={1}
                        unit=" ms"
                        onChange={(attackMs) => patchParams({ attackMs })}
                      />
                      <RotaryKnob
                        label="Восстановление"
                        tip="Как быстро компрессор отпускает после пика. Быстрее - живее, медленнее - ровнее и спокойнее."
                        value={params.releaseMs}
                        min={20}
                        max={400}
                        step={5}
                        unit=" ms"
                        onChange={(releaseMs) => patchParams({ releaseMs })}
                      />
                    </KnobGroup>

                    <KnobGroup
                      title="Окрас"
                      hint='Ширина стерео и насыщенность - объём и "тепло" звука.'
                      onReset={() =>
                        patchParams({
                          stereoWidth: PRESET_NEUTRAL.stereoWidth,
                          saturation: PRESET_NEUTRAL.saturation,
                        })
                      }
                    >
                      <RotaryKnob
                        label="Стерео"
                        tip='1 - как в исходнике, выше - шире и объёмнее, ниже - уже, ближе к моно. Слишком широко может "плыть" на телефоне.'
                        value={params.stereoWidth}
                        min={0}
                        max={2}
                        step={0.05}
                        onChange={(stereoWidth) => patchParams({ stereoWidth })}
                      />
                      <RotaryKnob
                        label="Насыщенность"
                        tip='Добавляет плотность и "тепло" за счёт мягкого искажения. Сильнее - жирнее и горячее, но можно пережать.'
                        value={params.saturation}
                        min={0}
                        max={5}
                        step={0.1}
                        onChange={(saturation) => patchParams({ saturation })}
                      />
                    </KnobGroup>

                    <KnobGroup
                      title="Лимитер"
                      hint="Потолок громкости и финальные опции перед скачиванием."
                      onReset={() =>
                        patchParams({
                          ceilingDb: PRESET_NEUTRAL.ceilingDb,
                          softClip: PRESET_NEUTRAL.softClip,
                          monoBass: PRESET_NEUTRAL.monoBass,
                        })
                      }
                    >
                      <RotaryKnob
                        label="Потолок"
                        tip="Максимальная громкость на выходе, чтобы не было клиппинга. Чуть ниже нуля - безопаснее для площадок."
                        value={params.ceilingDb}
                        min={-3}
                        max={0}
                        step={0.1}
                        unit=" dB"
                        onChange={(ceilingDb) => patchParams({ ceilingDb })}
                      />
                      <div className="flex min-w-[10rem] flex-col justify-center gap-3 self-center pl-1">
                        <HintCheckbox
                          label="Мягкий клип"
                          tip="Плавно ограничивает самые громкие пики вместо жёсткого обрезания - звук плотнее и без треска."
                          checked={params.softClip}
                          onCheckedChange={(softClip) => patchParams({ softClip })}
                        />
                        <HintCheckbox
                          label="Моно-бас (в скачивании)"
                          tip="Собирает низ в центр. Трек стабильнее на телефонах и в клубе. Действует в скачанном файле."
                          checked={params.monoBass}
                          onCheckedChange={(monoBass) => patchParams({ monoBass })}
                        />
                      </div>
                    </KnobGroup>
                  </div>
                </div>
              </CollapsibleContent>
            </section>
          </Collapsible>
      </div>

      <Dialog
        open={payDialogOpen}
        onOpenChange={(open) => {
          setPayDialogOpen(open)
          if (!open) {
            setApplyCoupon(false)
            setCouponPreview(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Скачивание мастера</DialogTitle>
            <DialogDescription>
              Бесплатное скачивание уже использовано. Оплатите{" "}
              {downloadPriceRub} ₽ с баланса кабинета за одно дополнительное
              скачивание
            </DialogDescription>
          </DialogHeader>
          <CabinetApplyCouponControl
            orderType="tools_mastering_download"
            amountRub={downloadPriceRub}
            applied={applyCoupon}
            onAppliedChange={onCouponAppliedChange}
            compact
          />
          {(() => {
            const due =
              applyCoupon && couponPreview ? couponPreview.finalAmountRub : downloadPriceRub
            const needTopup = walletBalance < due
            return (
              <>
                <p className="text-sm text-muted-foreground">
                  Баланс: {walletBalance.toLocaleString("ru-RU")} ₽
                  {needTopup ? (
                    <>
                      {" "}
                      ·{" "}
                      <Link
                        href="/cabinet/finance/balance"
                        className="text-primary underline-offset-2 hover:underline"
                      >
                        Пополнить
                      </Link>
                    </>
                  ) : null}
                </p>
                <DialogFooter className="gap-2 sm:gap-0">
                  <Button type="button" variant="outline" onClick={() => setPayDialogOpen(false)}>
                    Отмена
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void startPaymentFromBalance()}
                    disabled={paying || needTopup}
                  >
                    {paying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    {due <= 0
                      ? "Получить бесплатно"
                      : `Оплатить ${due.toLocaleString("ru-RU")} ₽ с баланса`}
                  </Button>
                </DialogFooter>
              </>
            )
          })()}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function ToolsMasteringClient() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Загрузка…
        </div>
      }
    >
      <ToolsMasteringInner />
    </Suspense>
  )
}

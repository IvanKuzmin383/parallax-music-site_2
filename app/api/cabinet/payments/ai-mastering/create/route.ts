import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { beginWalletCheckout } from "@/lib/wallet-checkout"
import { createOrder } from "@/lib/orders"
import { MAX_AI_MASTERING_TRACKS } from "@/lib/ai-mastering-pricing"
import { getServicePriceRub } from "@/lib/service-prices"
import { beginMasteringUpload, finishMasteringUpload, publishMasteringUpload } from "@/lib/ai-mastering-uploads"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import {
  MultipartRequestError,
  ParsedMultipartFile,
  parseMultipartRequestStream,
} from "@/lib/node-streaming-multipart"
import { MAX_CABINET_WAV_BYTES, MAX_CABINET_WAV_MB } from "@/lib/cabinet-wav-upload-limits"
import {
  couponServiceDetailsFromPricing,
  resolveCouponPricingFromBody,
} from "@/lib/cabinet-coupon-apply"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_WAV_BYTES = MAX_CABINET_WAV_BYTES
const WAV_PREFIX_STEPS = [64 * 1024, 512 * 1024, 2 * 1024 * 1024, 8 * 1024 * 1024] as const

export async function POST(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  const user = await getCabinetUserByEmail(session.email)
  if (!user) {
    return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
  }

  const contentType = request.headers.get("content-type") || ""
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json({ error: "Ожидается multipart/form-data" }, { status: 400 })
  }

  let batch: Awaited<ReturnType<typeof beginMasteringUpload>> | undefined
  let published = false
  try {
    batch = await beginMasteringUpload()
    const multipart = await parseMultipartRequestStream(request, {
      uploadDir: batch.uploadDir,
      strictFileWrites: true,
      maxFiles: MAX_AI_MASTERING_TRACKS,
      maxFields: 20,
      // Busboy генерирует limit при достижении границы, включаем сам лимит.
      maxFileSizeBytes: MAX_WAV_BYTES + 1,
      maxFieldSizeBytes: 64 * 1024,
    })
    try {
      const consentRaw = multipart.getField("consentOfferLicense")
      if (consentRaw !== "true") {
        return NextResponse.json(
          {
            error:
              "Необходимо подтвердить согласие и ознакомление с публичной офертой и лицензионными условиями",
          },
          { status: 400 }
        )
      }

      const tracksCountRaw = multipart.getField("tracksCount")
      const tracksCount = Number(tracksCountRaw)
      if (
        !Number.isInteger(tracksCount) ||
        Number.isNaN(tracksCount) ||
        tracksCount < 1 ||
        tracksCount > MAX_AI_MASTERING_TRACKS
      ) {
        return NextResponse.json(
          { error: `Количество треков должно быть от 1 до ${MAX_AI_MASTERING_TRACKS}` },
          { status: 400 }
        )
      }

      if (multipart.files.length > tracksCount) {
        return NextResponse.json({ error: "Загружены лишние файлы" }, { status: 400 })
      }
      const wavFiles: ParsedMultipartFile[] = []
      for (let i = 0; i < tracksCount; i++) {
        const file = multipart.getFile(`audio_${i}`)
        if (!file) {
          return NextResponse.json(
            { error: `Прикрепите WAV-файл для позиции ${i + 1}` },
            { status: 400 }
          )
        }
        if (!file.originalFilename.toLowerCase().endsWith(".wav")) {
          return NextResponse.json(
            { error: `Позиция ${i + 1}: нужен файл в формате WAV` },
            { status: 400 }
          )
        }
        if (file.size > MAX_WAV_BYTES) {
          return NextResponse.json(
            { error: `Позиция ${i + 1}: размер WAV не более ${MAX_CABINET_WAV_MB} MB` },
            { status: 400 }
          )
        }
        const stereoErr = await validateWavFormatFromFilePath(
          file.tempFilePath, WAV_PREFIX_STEPS, "mastering"
        )
        if (stereoErr) {
          return NextResponse.json({ error: `Позиция ${i + 1}: ${stereoErr}` }, { status: 400 })
        }
        wavFiles.push(file)
      }

      const contactEmailRaw = String(multipart.getField("contactEmail") ?? "").trim()
      const contactTelegramRaw = String(multipart.getField("contactTelegram") ?? "").trim()

      if (!contactEmailRaw && !contactTelegramRaw) {
        return NextResponse.json(
          { error: "Укажите email или Telegram для связи" },
          { status: 400 }
        )
      }

      if (contactEmailRaw && !EMAIL_REGEX.test(contactEmailRaw)) {
        return NextResponse.json({ error: "Некорректный email" }, { status: 400 })
      }

      if (contactTelegramRaw && contactTelegramRaw.length < 2) {
        return NextResponse.json({ error: "Некорректный Telegram" }, { status: 400 })
      }

      const unitPrice = await getServicePriceRub("ai_mastering")
      const baseAmount = tracksCount * unitPrice
      const applyCouponField = String(multipart.getField("applyCoupon") ?? "").trim()
      const raw = {
        requestId: multipart.getField("requestId"),
        expectedAmountRub: Number(multipart.getField("expectedAmountRub") ?? "invalid"),
        applyCoupon: applyCouponField === "1" || applyCouponField === "true",
        couponCode: String(multipart.getField("couponCode") ?? "").trim() || undefined,
        tracksCount, contactEmailRaw, contactTelegramRaw,
        files: wavFiles.map(f => [f.originalFilename, f.size]),
      }
      const priced = await resolveCouponPricingFromBody({
        userId: user.id,
        orderType: "ai_mastering",
        amountRub: baseAmount,
        body: raw,
      })
      const checkout = await beginWalletCheckout(user.id, "ai_mastering", raw, priced)
      if ("response" in checkout) return checkout.response
      const displayNames = wavFiles.map((f) => f.originalFilename.trim() || "track.wav")

      let order
      try {
        order = await createOrder({
          orderType: "ai_mastering",
          userId: user.id,
          tracksCount,
          totalAmount: priced.amountRub.toFixed(2),
          contactEmail: contactEmailRaw || undefined,
          contactTelegram: contactTelegramRaw || undefined,
          serviceDetails: {
            trackTitles: displayNames,
            originalFilenames: displayNames,
            ...couponServiceDetailsFromPricing(priced),
          },
        })
        await publishMasteringUpload(batch, order.id, wavFiles)
        published = true
      } catch (err) {
        await checkout.cancelBeforePayment()
        console.error("[payments/ai-mastering/create] Failed to prepare order:", order?.id, err)
        return NextResponse.json(
          { error: "Не удалось сохранить файлы, попробуйте позже" },
          { status: 500 }
        )
      }

      return await checkout.pay(order)
    } finally {
      if (!published) await multipart.cleanup()
    }
  } catch (error) {
    if (error instanceof MultipartRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[payments/ai-mastering/create] Unexpected error:", error)
    return NextResponse.json({ error: "Не удалось обработать заказ" }, { status: 500 })
  } finally {
    if (batch) await finishMasteringUpload(batch, published)
  }
}

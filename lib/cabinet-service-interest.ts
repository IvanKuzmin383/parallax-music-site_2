import { NextResponse } from "next/server"
import { appendSupportMessage, SUPPORT_MESSAGE_MAX_LEN } from "@/lib/support-chat"
import { isStaffNotificationConfigured, notifyStaffInBackground } from "@/lib/form-notifications"
import { escapeHtml } from "@/lib/telegram"

const serviceTitles = {
  "vk-ads": "Продвижение в VK",
  "yandex-ads": "Продвижение в Яндекс Директ",
  radio: "Ротация на радио",
  tiktok: "TikTok / Блогеры",
  deposit: "Интерес к депонированию",
}

export async function respondWithServiceInterest(params: {
  userId: string
  service: keyof typeof serviceTitles
  trackTitle: string
  trackLink: string
  comment: string
  contact?: string
  budget?: string
  price?: string
  promotionObject?: string
  campaignGoal?: string
}) {
  const title = serviceTitles[params.service]
  const body = [
    title,
    "Деньги не списаны.",
    params.trackTitle && `Название: ${params.trackTitle}`,
    params.trackLink && `Ссылка: ${params.trackLink}`,
    params.promotionObject && `Объект продвижения: ${params.promotionObject}`,
    params.campaignGoal && `Цель кампании: ${params.campaignGoal}`,
    params.budget && `Бюджет: ${params.budget}`,
    params.price && `Ориентир цены: ${params.price}`,
    params.contact && `Контакт для связи: ${params.contact}`,
    params.comment && `Комментарий: ${params.comment}`,
  ].filter(Boolean).join("\n")
  if (body.includes("\0")) {
    return NextResponse.json({ error: "Уберите недопустимые символы из заявки" }, { status: 400 })
  }

  let saved: Awaited<ReturnType<typeof appendSupportMessage>>
  try {
    saved = await appendSupportMessage({
      author: "user", userId: params.userId, body, serviceRequest: true,
    })
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_BODY") {
      return NextResponse.json({
        error: `Сократите текст заявки. Лимит сообщения в поддержке - ${SUPPORT_MESSAGE_MAX_LEN} символов.`,
      }, { status: 400 })
    }
    console.error("[service-interest] support message not saved", params.service)
    return NextResponse.json({
      error: "Не удалось сохранить заявку. Проверьте чат поддержки и повторите попытку.",
    }, { status: 503 })
  }

  const number = saved.message.body.split("\n", 1)[0]
  if (!saved.reused && isStaffNotificationConfigured()) {
    // Детали и контакт остаются в диалоге. Внешним каналам достаточно номера и ссылки.
    const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru").replace(/\/$/, "")
    await notifyStaffInBackground({
      telegramMessage: [
        `<b>${escapeHtml(number)}</b> · ${escapeHtml(title)}`,
        `<a href="${escapeHtml(site)}/admin26081993/support">Открыть поддержку</a>`,
      ].join("\n"),
      emailSubject: `[Parallax] ${number} · ${title}`,
      logContext: `payments/${params.service}/interest`,
    })
  }

  return NextResponse.json({
    ok: true,
    stub: true,
    requestId: saved.message.id,
    message: `${number} сохранена в чате поддержки. ${params.service === "deposit"
      ? "Свяжемся с вами, когда услуга станет доступна."
      : "Менеджер свяжется с вами для уточнения деталей."}`,
  })
}

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { registerCabinetUser } from "@/lib/register-cabinet-user"
import { escapeHtml } from "@/lib/telegram"
import { notifyStaffInBackground } from "@/lib/form-notifications"
import { createCabinetSession, CABINET_SESSION_COOKIE } from "@/lib/cabinet-auth"
import { verifyTurnstileToken } from "@/lib/turnstile"

const registerSchema = z.object({
  email: z.string().email("Неверный формат email"),
  password: z.string().min(10, "Пароль должен быть не менее 10 символов"),
  artistName: z.string().optional(),
  telegram: z.string().optional(),
  captchaToken: z.string().optional(),
  /** 6-значный код из письма */
  emailCode: z.string().trim().min(4).max(12),
  /** Код из ?ref= / cookie партнёрки */
  referralCode: z.string().max(40).optional(),
  consentPersonalData: z.literal(true, {
    errorMap: () => ({ message: "Необходимо согласие на обработку персональных данных" }),
  }),
  consentPrivacyPolicy: z.literal(true, {
    errorMap: () => ({ message: "Необходимо подтвердить ознакомление с политикой конфиденциальности" }),
  }),
  consentTermsOfUse: z.literal(true, {
    errorMap: () => ({ message: "Необходимо согласие с условиями использования сервиса" }),
  }),
})

function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge,
    path: "/",
  }
}

export async function POST(request: NextRequest) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Неверный JSON" }, { status: 400 })
  }

  const parsed = registerSchema.safeParse(body)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    const validationMessage = firstIssue?.message || "Ошибка валидации"

    return NextResponse.json(
      { error: validationMessage, errors: parsed.error.flatten() },
      { status: 400 }
    )
  }

  try {
    const ipHeader = request.headers.get("x-forwarded-for") || ""
    const clientIp = ipHeader.split(",")[0]?.trim() || null

    const isHuman = await verifyTurnstileToken(parsed.data.captchaToken, clientIp)
    if (!isHuman) {
      return NextResponse.json({ error: "Подтвердите, что вы не робот" }, { status: 429 })
    }

    const existingUser = await getCabinetUserByEmail(parsed.data.email, { includeDisabled: true })
    if (existingUser) {
      return NextResponse.json(
        { error: "Пользователь с таким email уже существует, используйте вход" },
        { status: 400 }
      )
    }

    const result = await registerCabinetUser(parsed.data)
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, code: result.code },
        { status: result.status }
      )
    }
    const { user, paidOrders } = result

    try {
      const { attachReferrerOnRegister, ensureReferralCode, tryGrantReferralPaymentBonus } = await import(
        "@/lib/cabinet-referrals"
      )
      await ensureReferralCode(user.id, user.email)
      await attachReferrerOnRegister({
        userId: user.id,
        referralCode: parsed.data.referralCode,
      })
      for (const paidOrder of paidOrders) {
        await tryGrantReferralPaymentBonus({
          referredUserId: user.id,
          order: paidOrder,
          provider: "tbank",
        })
      }
      const { tryEvaluateAchievements } = await import("@/lib/cabinet-achievements")
      await tryEvaluateAchievements(user.id)
    } catch (e) {
      console.error("[cabinet/register] gamification hook failed", e)
    }

    const token = createCabinetSession(user.email, {
      userAgent: request.headers.get("user-agent"),
      ip: clientIp,
    })

    const messageLines = [
      "<b>Новая регистрация в кабинете</b>",
      "",
      `<b>Email:</b> ${escapeHtml(user.email)}`,
      user.artistName ? `<b>Артист:</b> ${escapeHtml(user.artistName)}` : null,
      user.telegram ? `<b>Telegram:</b> ${escapeHtml(user.telegram)}` : null,
      "",
      "#регистрация #кабинет",
    ].filter(Boolean) as string[]

    await notifyStaffInBackground({
      telegramMessage: messageLines.join("\n"),
      emailSubject: `[Parallax] Регистрация: ${user.email}`,
      logContext: "cabinet/register",
    })

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          artistName: user.artistName,
          createdAt: user.createdAt,
          subscriptionName: user.subscriptionName,
          subscriptionExpiresAt: user.subscriptionExpiresAt,
        },
      },
      { status: 201 }
    )
    response.cookies.set(CABINET_SESSION_COOKIE, token, sessionCookieOptions(86400))
    return response
  } catch (error) {
    if (error instanceof Error && error.message.includes("already exists")) {
      return NextResponse.json(
        { error: "Пользователь с таким email уже существует, используйте вход" },
        { status: 400 }
      )
    }
    console.error("Error registering cabinet user:", error)
    return NextResponse.json({ error: "Не удалось создать пользователя" }, { status: 500 })
  }
}

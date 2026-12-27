import { NextRequest, NextResponse } from "next/server"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getOrderById } from "@/lib/orders"
import { isPaymentOrderId } from "@/lib/payment-return"

export async function GET(request: NextRequest) {
  try {
    const response = await getStatus(request)
    response.headers.set("Cache-Control", "no-store")
    return response
  } catch {
    return NextResponse.json(
      { error: "Не удалось проверить статус" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    )
  }
}

async function getStatus(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  const orderId = request.nextUrl.searchParams.get("orderId")?.trim()
  if (!orderId || !isPaymentOrderId(orderId)) {
    return NextResponse.json({ error: "Некорректный orderId" }, { status: 400 })
  }

  const user = await getCabinetUserByEmail(session.email)
  if (!user) {
    return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
  }

  const order = await getOrderById(orderId)
  if (!order) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 })
  }

  const ownsById = Boolean("userId" in order && order.userId && order.userId === user.id)
  const ownsByEmail = Boolean(
    "userEmail" in order &&
      typeof order.userEmail === "string" &&
      order.userEmail.trim().toLowerCase() === user.email.trim().toLowerCase()
  )
  if (!ownsById && !ownsByEmail) {
    return NextResponse.json({ error: "Доступ запрещен" }, { status: 403 })
  }

  return NextResponse.json({
    orderId: order.id,
    status: order.status,
    paid: order.status === "paid",
    orderType: order.orderType,
  })
}

import { NextRequest, NextResponse } from "next/server"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"

// Старые формы не выбирали способ оплаты. Их запросы нельзя передавать на списание с баланса.
export async function POST(request: NextRequest) {
  if (!getCabinetSession(getCabinetToken(request))) {
    return NextResponse.json(
      { error: "Войдите в кабинет для оплаты", code: "auth_required" },
      { status: 401 }
    )
  }
  return NextResponse.json(
    { error: "Оформите Fix в разделе «Подписка и тарифы» в кабинете.", code: "checkout_retired" },
    { status: 410 }
  )
}

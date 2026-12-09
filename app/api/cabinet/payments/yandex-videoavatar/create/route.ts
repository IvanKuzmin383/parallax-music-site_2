import { NextResponse } from "next/server"

/** Услуга снята с витрины; существующие заказы обрабатываются как раньше. */
export async function POST() {
  return NextResponse.json(
    { error: "Услуга «Видеоаватар для Яндекс Музыки» больше не доступна" },
    { status: 410 },
  )
}

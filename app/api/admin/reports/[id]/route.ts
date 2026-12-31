import { NextRequest, NextResponse } from "next/server"
import { RoyaltyConflict } from "@/lib/royalty-balance"
import { getAdminToken, verifySession } from "@/lib/auth"
import { getReportById, updateReport, deleteReport } from "@/lib/streaming-reports"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { id } = await params
    const report = await getReportById(id)
    
    if (!report) {
      return NextResponse.json({ error: "Отчет не найден" }, { status: 404 })
    }
    
    return NextResponse.json({ report })
  } catch (error) {
    console.error("Error fetching report:", error)
    return NextResponse.json(
      { error: "Не удалось загрузить отчет" },
      { status: 500 }
    )
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { id } = await params
    const body = await request.json()
    
    if (typeof body.updatedAt !== "string") {
      return NextResponse.json({ error: "Обновите список отчётов перед редактированием" }, { status: 409 })
    }
    const updateData: { amount?: number; fileName?: string } = {}
    if (body.amount !== undefined) {
      const amount = body.amount
      if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
        return NextResponse.json(
          { error: "Сумма должна быть положительным числом" },
          { status: 400 }
        )
      }
      updateData.amount = amount
    }
    if (body.fileName !== undefined) {
      if (typeof body.fileName !== "string" || !body.fileName.trim()) {
        return NextResponse.json({ error: "Укажите имя файла" }, { status: 400 })
      }
      updateData.fileName = body.fileName
    }
    
    const report = await updateReport(id, updateData, body.updatedAt)
    
    if (!report) {
      return NextResponse.json({ error: "Отчет не найден" }, { status: 404 })
    }
    
    return NextResponse.json({ report })
  } catch (error) {
    if (error instanceof RoyaltyConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error("Error updating report:", error)
    return NextResponse.json(
      { error: "Не удалось обновить отчет" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { id } = await params
    const version = request.nextUrl.searchParams.get("updatedAt")
    if (!version) return NextResponse.json({ error: "Обновите список отчётов перед удалением" }, { status: 409 })
    const deleted = await deleteReport(id, version)
    
    if (!deleted) {
      return NextResponse.json({ error: "Отчет не найден" }, { status: 404 })
    }
    
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof RoyaltyConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error("Error deleting report:", error)
    return NextResponse.json(
      { error: "Не удалось удалить отчет" },
      { status: 500 }
    )
  }
}

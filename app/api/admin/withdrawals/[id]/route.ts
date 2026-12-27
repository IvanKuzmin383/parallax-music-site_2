import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAdminToken, verifySession } from "@/lib/auth"
import { updateWithdrawalRequestStatus } from "@/lib/withdrawal-requests"
import { RoyaltyConflict } from "@/lib/royalty-balance"

const updateStatusSchema = z.object({
  status: z.enum(["pending", "rejected", "completed"]),
})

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
    const { status } = updateStatusSchema.parse(body)
    
    const updated = await updateWithdrawalRequestStatus(id, status)
    
    if (!updated) {
      return NextResponse.json(
        { error: "Не удалось обновить статус заявки" },
        { status: 500 }
      )
    }

    return NextResponse.json({ request: updated })
  } catch (error) {
    if (error instanceof RoyaltyConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Ошибка валидации данных", errors: error.errors },
        { status: 400 }
      )
    }
    
    console.error("Error updating withdrawal request status:", error)
    return NextResponse.json(
      { error: "Не удалось обновить статус заявки" },
      { status: 500 }
    )
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { RoyaltyConflict } from '@/lib/royalty-balance'
import { notifyStaffInBackground } from '@/lib/form-notifications'
import { getCabinetToken, getCabinetSession } from '@/lib/cabinet-auth'
import { getCabinetUserByEmail } from '@/lib/cabinet-users'
import { checkKycVerifiedForDistribution } from '@/lib/cabinet-kyc-gate'
import { createWithdrawalRequest } from '@/lib/withdrawal-requests'
import {
  formatRub,
  snapshotWithdrawalPayout,
  WITHDRAWAL_RECIPIENT_STATUSES,
} from '@/lib/withdrawal-payout-calc'

const withdrawalSchema = z.object({
  amount: z.number().finite().min(1000, "Минимальная сумма вывода 1000 ₽"),
  type: z.enum(["sbp", "card"]),
  phone: z.string().trim().optional(),
  cardNumber: z.string().trim().optional(),
  bank: z.string().trim().optional(),
  recipientName: z.string().trim().min(2, "ФИО получателя обязательно"),
  recipientStatus: z.enum(WITHDRAWAL_RECIPIENT_STATUSES),
})

export async function POST(request: NextRequest) {
  try {
    const token = getCabinetToken(request)
    const session = getCabinetSession(token)
    if (!session) {
      return NextResponse.json(
        { success: false, error: "Не авторизован" },
        { status: 401 }
      )
    }

    const user = await getCabinetUserByEmail(session.email)
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Пользователь не найден" },
        { status: 404 }
      )
    }

    const kycGate = checkKycVerifiedForDistribution(user)
    if (kycGate) {
      return NextResponse.json(
        { success: false, ...kycGate.body },
        { status: kycGate.status }
      )
    }

    const body = await request.json()
    
    const validatedData = withdrawalSchema.parse(body)
    
    const currentBalance = user.streamingBalance || 0
    if (validatedData.amount > currentBalance) {
      return NextResponse.json(
        { success: false, error: "Недостаточно средств на балансе" },
        { status: 400 }
      )
    }

    const payout = snapshotWithdrawalPayout(validatedData.amount, validatedData.recipientStatus)
    
    if (validatedData.type === "sbp" && !validatedData.phone) {
      return NextResponse.json(
        { success: false, error: "Номер телефона обязателен для СБП" },
        { status: 400 }
      )
    }
    
    if (validatedData.type === "card") {
      if (!validatedData.cardNumber) {
        return NextResponse.json(
          { success: false, error: "Номер карты обязателен для банковской карты" },
          { status: 400 }
        )
      }
      if (!validatedData.bank) {
        return NextResponse.json(
          { success: false, error: "Название банка обязательно для банковской карты" },
          { status: 400 }
        )
      }
    }
    
    const withdrawalRequest = await createWithdrawalRequest(
      user.id,
      payout,
      validatedData.type,
      validatedData.recipientName,
      validatedData.type === "sbp" ? validatedData.phone : undefined,
      validatedData.type === "card" ? validatedData.cardNumber : undefined,
      validatedData.type === "card" ? validatedData.bank : undefined
    )
    
    // Реквизиты доступны сотруднику только в авторизованной админке.
    await notifyStaffInBackground({
      telegramMessage: `<b>Запрос на вывод средств</b>\nID заявки: ${withdrawalRequest.id}\nСумма: ${formatRub(payout.amount)}\n#вывод`,
      emailSubject: `[Parallax] Заявка на вывод ${withdrawalRequest.id}`,
      logContext: 'cabinet/withdrawal',
    })
    
    return NextResponse.json(
      { 
        success: true,
        message: "Запрос на вывод средств успешно создан",
        requestId: withdrawalRequest.id
      },
      { status: 200 }
    )
  } catch (error) {
    if (error instanceof RoyaltyConflict) {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 })
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { 
          success: false,
          error: "Ошибка валидации данных",
          errors: error.errors 
        },
        { status: 400 }
      )
    }
    
    console.error('Withdrawal request error', { name: error instanceof Error ? error.name : 'unknown' })
    
    return NextResponse.json(
      { 
        success: false,
        error: "Ошибка при обработке запроса"
      },
      { status: 500 }
    )
  }
}

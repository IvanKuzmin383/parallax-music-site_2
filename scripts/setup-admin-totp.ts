import { createInterface } from "node:readline/promises"
import { generateTotpSecret, verifyTotpCode } from "../lib/cabinet-totp"

async function setup() {
  const { stdin: input, stdout: output } = process
  if (!input.isTTY || !output.isTTY) {
    throw new Error("Запустите настройку в личном интерактивном терминале без перенаправления вывода.")
  }

  const rl = createInterface({ input, output })
  try {
    const secret = generateTotpSecret()
    output.write([
      "Добавьте запись Parallax Music Admin в приложении-аутентификаторе.",
      "Выберите ввод ключа вручную, тип по времени (TOTP), 6 цифр, 30 секунд, SHA-1.",
      "Сохраните ключ в защищённом хранилище отдельно от пароля. Не отправляйте его в чат.",
      "",
      secret,
      "",
    ].join("\n") + "\n")
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = await rl.question("Введите код из приложения для проверки: ")
      if (verifyTotpCode(secret, code)) {
        output.write("Код подтверждён. Установите показанный ключ в ADMIN_TOTP_SECRET нужного окружения.\n")
        output.write("Файлы и настройки сервера не изменялись. Закройте терминал и очистите историю вывода.\n")
        return
      }
      output.write("Код не подошёл. Проверьте ключ и автоматическую установку времени.\n")
    }
    throw new Error("Привязка не подтверждена. Удалите эту запись в приложении и начните заново.")
  } finally {
    rl.close()
  }
}

setup().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Настройка прервана.")
  process.exitCode = 1
})

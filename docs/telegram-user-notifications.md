# Telegram-уведомления для артистов

У артистов отдельный бот. Уведомления в колокольчике сохраняются независимо от доступности Telegram. В Telegram отправляются только выбранные типы. AI-анализ релиза остаётся в кабинете.

## Env на сервере

```bash
# Токен бота от @BotFather
TELEGRAM_USER_BOT_TOKEN=123456:ABC...

# Username бота без @
TELEGRAM_USER_BOT_USERNAME=YourParallaxBot

# Секрет для webhook (произвольная длинная строка)
TELEGRAM_USER_BOT_WEBHOOK_SECRET=длинный-случайный-секрет
```

Staff-бот (`TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`) не трогать - он для внутренних алертов.

## Миграция

```bash
pnpm db:migrate
# или на сервере ваш обычный скрипт миграций
```

Миграции 039 и 047 добавляют настройки, 055 сохраняет задания в `notification_outbox` в той же транзакции, что и уведомление или активная новость. После обновления нужен [планировщик доставки и напоминаний](operations-2026-12-27.md). Раз в минуту запускать `POST /api/cron/notifications` с серверным токеном в заголовке Authorization. Одной фоновой попытки из приложения недостаточно для массовой рассылки.

## Webhook

После деплоя один раз (подставьте токен и домен):

```bash
curl -X POST "https://api.telegram.org/bot${TELEGRAM_USER_BOT_TOKEN}/setWebhook" \
  -H "Content-Type: application/json" \
  -d "{
    \"url\": \"https://parallaxmusic.ru/api/telegram/user-bot/webhook\",
    \"secret_token\": \"${TELEGRAM_USER_BOT_WEBHOOK_SECRET}\",
    \"allowed_updates\": [\"message\"]
  }"
```

Проверка: `getWebhookInfo`.

## Поведение

1. Кабинет → Настройки → Уведомления → Подключить
2. Код на 15 минут + deep link `t.me/Bot?start=CODE`
3. Пользователь пишет код боту → привязка `telegram_chat_id`
4. Тумблеры: мастер + релизы / выводы / чат поддержки / новости
5. Отключить - сбрасывает привязку

## Типы → TG

| Событие | В Telegram |
|---------|------------|
| `release_status`, `release_moderation_note` | если "Релизы" |
| `upload_draft_expiring` | если "Релизы" и срок временной загрузки ещё актуален |
| `admin_message` | если включён общий переключатель |
| `withdrawal_status` | если "Выводы" |
| `support_reply` | если "Чат поддержки" |
| новости (`cabinet_announcements`) | если "Новости" |
| `payment_success`, `royalty_to_wallet` | никогда (и в колокольчик тоже не пишем) |
| `release_ai_analysis` | никогда |

# Parallax Music Partner API

Документация для лейблов и партнёрских сервисов (Swagger UI).

## Локально

```bash
pnpm dev
```

Открыть: [http://localhost:3000/partners/api](http://localhost:3000/partners/api)

OpenAPI JSON: [http://localhost:3000/partner-api/openapi.json](http://localhost:3000/partner-api/openapi.json)

## Что покрывает

- Auth (`X-API-Key`) и профиль партнёра
- Артисты (много артистов в одном лейбл-кабинете)
- Релизы: create → cover/audio → submit → статусы модерации/дистрибуции
- Статистика стримов
- Webhooks смены статуса

Справка работает в режиме чтения (`noindex`). Swagger UI, стили и спецификация загружаются с текущего домена. Отправка запросов, сохранение ключей и внешний валидатор отключены. Адрес API в спецификации справочный. Наличие описания не подтверждает доступность внешнего сервиса.

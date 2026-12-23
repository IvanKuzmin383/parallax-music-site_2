# SEO-исследование Parallax Music

Срез на 23 декабря 2026 по Москве. Начните с [выводов исследования](15-executive-summary.md) и [дорожной карты](12-seo-roadmap.md).

Дополнение от 24 декабря — [анализ выдачи Google по всем 35 стартовым фразам](16-google-serp-review.md) и [таблица органических результатов](google-serp-organic-2026-12-24.csv).

[Контрольный срез Яндекса](17-yandex-serp-review.md) по 10 фразам в России и [таблица органических результатов](yandex-serp-organic-2026-12-24.csv).

| Материалы | Содержание |
| --- | --- |
| [Инвентаризация](01-project-inventory.md), [технический аудит](02-technical-seo-audit.md) | Публичные маршруты, проверки стейджа и риски выхода |
| [Семантика](03-keywords.xlsx), [CSV](03-keywords.csv), [кластеры](04-keyword-clusters.xlsx) | Частотности, месячная динамика, сравнение с прошлым годом, интенты |
| [Карта страниц](05-seo-map.xlsx), [CSV](05-seo-map.csv), [брифы](08-page-briefs) | Действующие URL, кандидаты, 12 брифов на приоритетные страницы |
| [Обзор конкурентов](06-competitor-analysis.md), [сравнение](06-competitor-analysis.xlsx), [пробелы](07-keyword-gap.xlsx) | Публичные предложения, примеры, запросы для проверки |
| [План контента](09-content-strategy.xlsx), [продуктовые возможности](10-product-opportunities.xlsx), [перелинковка](11-internal-linking.md) | Темы, действия для пользователей, идеи инструментов и связи между страницами |
| [Мониторинг](13-seo-monitoring.md), [источники](14-research-sources.md) | Метрики, метод сбора, ограничения данных |

Пустые числовые ячейки сохраняют отсутствие наблюдения. Частотности в таблице относятся к России и ко всем устройствам. Конкурентные позиции требуют подтверждения в контролируемой выдаче, технические данные публичных страниц — проверки после восстановления стейджа.

## Воспроизведение выгрузки

Скрипты в `scripts` читают `YANDEX_FOLDER_ID` и `YANDEX_API_KEY` из существующего `.env` в корне проекта. Папка `wordstat-data` хранит локальные снимки API и исключена из Git. Поля в книге ссылаются на имена снимков, чтобы можно было проверить отдельные числа. Для сборки Excel используется `openpyxl`.

```powershell
python -X utf8 seo-research/scripts/collect_wordstat.py --help
python -X utf8 seo-research/scripts/collect_yandex_serp.py --help
python -X utf8 seo-research/scripts/export_research.py 'C:\Users\Admin\Downloads\parallax-seo-kit\parallax-seo-kit'
```

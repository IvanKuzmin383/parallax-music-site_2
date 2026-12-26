"""Build the addressable research tables from the original kit and local API cache."""

import argparse
import csv
import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parents[1]

PAGE_SECTIONS = {
    "YAM": "/blog/kak-vylozhit-pesnyu-v-yandeks-muzyku",
    "REQ": "/distribution#requirements",
    "PLAN": "/promotion#calendar",
    "ABOUT": "/#about",
    **{key: "/distribution#platforms" for key in ("PLAT", "VKM", "APPLE", "YTM")},
}

URLS = {
    **PAGE_SECTIONS,
    "VIDEO": "/features/music-video", "BLOGGERS": "/promotion/tiktok-shorts",
    "BIZ": "/features/business-music", "MASTER": "/features/online-mastering",
    "FX": "/tools/slowed-reverb", "SMART": "/prllx", "SNIP": "/features/snippets",
    "SHOT": "/features/video-shots", "GEN": "/features/music-generation",
    "ROY": "/distribution#analytics", "FIRST": "/blog/kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah",
    "AI": "/blog/kak-vypustit-ai-muzyku-na-ploschadki-i-mozhno-li-eyo-monetizirovat",
}
EXISTING = set(URLS) | {
    "HOME", "DIST", "PRICE", "PROM", "VK", "PLAY", "DIRECT", "RADIO", "TOOLS",
    "COVER", "VERT", "LYRICS", "POEM", "CASES",
}
QUICK = {"DIST", "PRICE", "VIDEO", "VK", "PLAY", "RADIO", "FX", "MASTER", "COVER", "SMART", "FIRST", "AI"}
GOOGLE_MAP_NOTES = {
    "HOME": "Комбинированная фраза имеет по 4 общих URL с дистрибуцией и продвижением. Сохранить главную общим входом.",
    "DIST": "Сохранить основной URL выпуска. С запросом о площадках 5 общих URL: добавить раздел площадок. С продвижением 0 общих URL.",
    "PRICE": "С дистрибуцией 3 общих URL, в выдаче заметны сравнения цен и моделей оплаты. Оставить /pricing. Fix отдельно ещё не проверен.",
    "PROM": "С дистрибуцией 0 общих URL. С блогерами — 5, с рекламой VK и плейлистами Яндекса — по 1. Хаб и конкретные услуги сохранить.",
    "TOOLS": "Широкая фраза захватывает магазины музыкальных инструментов. Для каталога тестировать ‘онлайн-сервисы для артистов’.",
    "MASTER": "В верхней выдаче рабочие редакторы мастеринга. Показать запуск, сравнение до/после и условия экспорта.",
    "COVER": "В верхней выдаче редакторы и генераторы обложек. Приоритет — пример и готовый файл под требования релиза.",
    "SMART": "Смешаны музыкальные страницы и ссылки для плейлистов и маркетинга. Проверить уточнение ‘смартлинк для музыкального релиза’.",
    "FIRST": "С требованиями к релизу 4 общих URL. Начать с одной сильной инструкции с техническим чек-листом.",
    "CASES": "В выдаче отдельные кейсы и подборки. Публиковать цель, канал, период, бюджет и измеренный результат.",
    "AI": "Отдельный интент. Обновить статью, коммерческий URL зависит от условий и дополнительной проверки.",
    "VIDEO": "Сохранить отдельную страницу. С дистрибуцией музыки 1 общий URL, с видеошотами 0.",
    "VERT": "Интент смешанный: услуги, инструкции и редакторы. С видеошотами 0 общих URL.",
    "SHOT": "В выдаче преобладают инструкции и требования. С вертикальными видео и дистрибуцией клипов 0 общих URL.",
    "FX": "Все 10 результатов ведут в инструмент или редактор эффекта. Отдельно проверить запрос «замедлить песню онлайн».",
    "BIZ": "Измеренная формулировка ведёт преимущественно к добавлению музыки в видео и трансляции. Уточнить семантику.",
    "DEPOSIT": "В выдаче профильные услуги и справочные страницы. Запуск зависит от готовности процесса.",
    "POEM": "В выдаче услуги заказа, подарочные песни и отдельные генераторы. Проверить соответствие предложению.",
}
YANDEX_MAP_NOTES = {
    "DIST": "С тарифами, разовой дистрибуцией и дистрибуцией ИИ-музыки по одному общему URL. Сохранить /distribution для общего выпуска.",
    "PRICE": "Запросы о Fix имеют самостоятельные признаки, но между собой делят только 2 URL. Сначала выделить блок Fix на /pricing и проверить конверсию.",
    "AI": "Две формулировки ИИ-выпуска делят 5 URL, с общей дистрибуцией 1 и 0. Начать с одной сильной статьи. Лендинг услуги возможен после проверки правил и процесса.",
    "FX": "С замедлением песни 1 общий URL. Для отдельной страницы нужен режим простого замедления с точным описанием изменения высоты звука.",
    "SMART": "Две формулировки делят 5 URL. Один лендинг смартлинка для релиза. Сначала согласовать индексируемый адрес: /prllx сейчас указывает canonical на prllx.link.",
}


def read(path, delimiter=","):
    with path.open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file, delimiter=delimiter))


def export(name, sheets, csv_export=False):
    book = Workbook()
    book.remove(book.active)
    for title, table in sheets.items():
        sheet = book.create_sheet(title)
        for index, row in enumerate(table, 1):
            sheet.append(row)
            for cell in sheet[index]:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
                cell.alignment = Alignment(vertical="top", wrap_text=True)
                if index == 1:
                    cell.fill = PatternFill("solid", fgColor="242135")
                    cell.font = Font(bold=True, color="FFFFFF")
        sheet.freeze_panes = "B2"
        sheet.auto_filter.ref = sheet.dimensions
        for i, column in enumerate(zip(*table), 1):
            sheet.column_dimensions[get_column_letter(i)].width = min(52, max(13, max(len(str(x or "")) for x in column) + 2))
    book.save(ROOT / f"{name}.xlsx")
    if csv_export:
        with (ROOT / f"{name}.csv").open("w", encoding="utf-8-sig", newline="") as file:
            csv.writer(file, delimiter=";").writerows(next(iter(sheets.values())))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kit", type=Path)
    kit = parser.parse_args().kit
    pages = read(kit / "seo-pages.csv")
    indexed = {p["page_id"]: p for p in pages}

    def url(cluster):
        return URLS.get(cluster) or (indexed[cluster]["proposed_path"] if cluster in EXISTING else "")

    observations = {}
    monthly = defaultdict(dict)
    raw_files = sorted((ROOT / "wordstat-data/raw").glob("*.json"))
    dynamic_rows = [["Фраза", "Регион", "Устройства", "Запрос от", "Запрос до", "Месяц", "Количество", "Получено UTC", "Исходник"]]
    for file in raw_files:
        item = json.loads(file.read_text(encoding="utf-8"))
        request, response = item["request"], item["response"]
        if request["regions"] != ["225"]:
            continue
        phrase = request["phrase"]
        if item["method"] == "dynamics":
            monthly[phrase].update(
                (point["date"][:7], int(point["count"]))
                for point in response.get("results", []) if "count" in point
            )
            dynamic_rows.extend([
                [phrase, 225, "all", request["fromDate"], request["toDate"], point["date"],
                 int(point["count"]) if "count" in point else None, item["collected_at_utc"], file.name]
                for point in response.get("results", [])
            ])
        else:
            if phrase.startswith('"!'):
                mode, keyword = "exact_forms", " ".join(word.removeprefix("!") for word in phrase.strip('"').split())
            else:
                mode, keyword = ("quoted" if phrase.startswith('"') else "broad"), phrase.strip('"')
            total = response.get("totalCount")
            observations[(keyword, mode)] = (
                int(total) if total is not None else None, item["collected_at_utc"], file.name,
            )

    candidates = {
        row["keyword"].strip().lower(): (row["page_id"], row["intent"], "Стартовый архив")
        for row in read(kit / "seo-keywords.csv")
    }
    for seed_file in ("expansion-seeds.csv", "api-discovery-seeds.csv"):
        for row in read(ROOT / seed_file) if (ROOT / seed_file).exists() else []:
            candidates.setdefault(row["keyword"], (row["page_id"], row["intent"], "Wordstat: связанные фразы" if seed_file.startswith("api") else "Дополнительная семантика"))
    serp_export = ROOT / "google-serp-organic-2026-12-24.csv"
    google_serp = read(serp_export, delimiter=";") if serp_export.exists() else []
    google_terms = {row["Запрос"] for row in google_serp}
    yandex_export = ROOT / "yandex-serp-organic-2026-12-24.csv"
    yandex_serp = read(yandex_export, delimiter=";") if yandex_export.exists() else []
    yandex_terms = {row["Запрос"] for row in yandex_serp}
    for term, cluster, intent in (
        ("как выпустить ии музыку на площадки", "AI", "информационный"),
        ("смартлинк для музыкального релиза", "SMART", "инструмент"),
    ):
        if term in yandex_terms:
            candidates.setdefault(term, (cluster, intent, "Контрольные фразы Яндекса"))
    gap_rows = [["Кластер", "Запрос", "Текущий вход", "Предлагаемое действие", "Широкая RU", "Кавычки RU"]]
    keyword_rows = [["keyword", "Кластер", "Интент", "Текущий URL", "Источник кандидата", "Регион", "Широкая 30 дн.", "В кавычках 30 дн.", "Дата широкой UTC", "Дата кавычек UTC", "Данные API", "Органическая конкуренция", "Google частота", "Фиксация форм 30 дн.", "Дата фиксации форм UTC"]]
    cluster_terms = defaultdict(list)
    for term, (cluster, intent, source) in candidates.items():
        broad = observations.get((term, "broad"), (None, "", ""))
        quoted = observations.get((term, "quoted"), (None, "", ""))
        exact = observations.get((term, "exact_forms"), (None, "", ""))
        engines = [engine for engine, terms in (("Google", google_terms), ("Яндекс", yandex_terms)) if term in terms]
        competition = f"{', '.join(engines)}, Keys.so, 24.12.2026" if engines else "SERP не измерен"
        keyword_rows.append([term, cluster, intent, url(cluster), source, "RU (225)", broad[0], quoted[0], broad[1], quoted[1], " | ".join(path for path in (broad[2], quoted[2], exact[2]) if path), competition, None, exact[0], exact[1]])
        cluster_terms[cluster].append(term)
        if source != "Стартовый архив":
            gap_rows.append([cluster, term, url(cluster), "Сверить со страницей и выдачей" if url(cluster) else "Проверить самостоятельный интент и готовность продукта", broad[0], quoted[0]])

    map_rows = [["ID", "Текущий либо рекомендуемый вход", "Кандидат из архива", "Тип", "Решение", "Целевой запрос", "Конкуренты/референсы", "Примечание", "Google, Keys.so, 24.12.2026", "Яндекс, Keys.so, 24.12.2026"]]
    cluster_rows = [["ID", "Текущий вход", "Интент", "Размер группы", "Решение", "Проверка SERP"]]
    for p in pages:
        key = p["page_id"]
        decision = "Оптимизировать действующий вход" if key in QUICK else "Уточнить содержание существующего входа" if key in EXISTING else "Проверить как гипотезу"
        if key in PAGE_SECTIONS:
            decision = "Инструкция в блоге" if key == "YAM" else "Раздел существующей страницы"
        if key == "DEPOSIT":
            decision = "Отложено: подтверждена форма интереса, проверить выдачу документа"
        google_note = GOOGLE_MAP_NOTES.get(key, "") if google_serp else ""
        yandex_note = YANDEX_MAP_NOTES.get(key, "") if yandex_serp else ""
        note = (
            "Личный плейлист и публичный выпуск, карточка артиста, исправление ошибок. Ссылка из FAQ /distribution"
            if key == "YAM" else "Архивный URL — исходная гипотеза"
        )
        map_rows.append([key, url(key), p["proposed_path"], p["intent"], decision, p["primary_keyword"], p["evidence_urls"], note, google_note, yandex_note])
        coverage = [(engine, len(terms.intersection(cluster_terms[key]))) for engine, terms in (("Google", google_terms), ("Яндекс", yandex_terms))]
        serp_status = ", ".join(f"{engine} — {count}" for engine, count in coverage if count) or "Ожидает контролируемой проверки"
        cluster_rows.append([key, url(key), p["intent"], len(cluster_terms[key]), decision, serp_status])
    for key in sorted(set(cluster_terms) - set(indexed)):
        cluster_rows.append([key, "", "инструмент", len(cluster_terms[key]), "Исследовать, URL пока не назначен", "Ожидает контролируемой проверки"])
    trends = [["Фраза", "Наблюдаемые месяцы", "Три последних сопоставимых месяца", "Сумма этих месяцев", "Годом ранее", "YoY %", "Месяц максимума (в наблюдениях)"]]
    for phrase, counts in sorted(monthly.items()):
        pairs = [(month, f"{int(month[:4]) - 1}{month[4:]}") for month in sorted(counts)]
        pairs = [(month, before) for month, before in pairs if before in counts][-3:]
        recent = sum(counts[month] for month, _ in pairs) if len(pairs) == 3 else None
        prior = sum(counts[before] for _, before in pairs) if len(pairs) == 3 else None
        trends.append([phrase, len(counts), ", ".join(month for month, _ in pairs), recent, prior,
                       round((recent / prior - 1) * 100, 1) if prior else None,
                       max(counts, key=counts.get) if counts else ""])
    export("03-keywords", {"Семантика": keyword_rows, "Динамика": dynamic_rows, "Сопоставление YoY": trends}, csv_export=True)
    export("04-keyword-clusters", {"Кластеры": cluster_rows})
    export("05-seo-map", {"Карта": map_rows}, csv_export=True)
    gap_sheets = {"Контентные пробелы": gap_rows, "Статус": [["Метод", "Ограничение"], ["Сверка запросов с текущими каталогами и открытыми конкурентами", "Срезы покрывают проверенные фразы. Полные списки ключей доменов не измерены."]]}
    for name, serp in (("Google, 24.12.2026", google_serp), ("Яндекс, 24.12.2026", yandex_serp)):
        if serp:
            columns = list(serp[0])
            gap_sheets[name] = [columns, *([row[col] for col in columns] for row in serp)]
    export("07-keyword-gap", gap_sheets)

    def with_demand(row, term):
        broad = observations.get((term, "broad"), (None, "", ""))
        quoted = observations.get((term, "quoted"), (None, "", ""))
        return [*row, term, broad[0], quoted[0], broad[1], quoted[1], "Ожидает проверки"]

    demand_columns = ["Измеренная фраза", "Широкая RU", "Кавычки RU", "Дата широкой UTC",
                      "Дата кавычек UTC", "Проверка конкуренции"]
    for basename in ("06-competitor-analysis", "09-content-strategy", "10-product-opportunities"):
        source = ROOT / f"{basename}.tsv"
        if not source.exists():
            continue
        with source.open(encoding="utf-8-sig", newline="") as file:
            table = list(csv.reader(file, delimiter="\t"))
        if basename == "09-content-strategy":
            table = [[*table[0], *demand_columns], *(with_demand(row, row[1]) for row in table[1:])]
        if basename == "10-product-opportunities":
            product_rows = [[*table[0], *demand_columns]]
            for row in table[1:]:
                terms = [term for key in row[1].split(" / ") for term in cluster_terms[key]]
                measured_terms = [term for term in terms if observations.get((term, "quoted"), (None,))[0] is not None]
                measured_terms.sort(key=lambda term: observations[(term, "quoted")][0], reverse=True)
                product_rows.extend(with_demand(row, term) for term in (measured_terms[:3] or [""]))
            table = product_rows
        export(basename, {"Исследование": table})
    (ROOT / "route-files.txt").write_text("\n".join(
        "/" + file.parent.relative_to(ROOT.parent / "app").as_posix().strip(".")
        for file in sorted((ROOT.parent / "app").rglob("page.tsx"))
    ) + "\n", encoding="utf-8")
    print(f"Кандидатов: {len(candidates)}; ячеек Wordstat Top: {sum(value[0] is not None for value in observations.values())}; строк динамики: {len(dynamic_rows)-1}; дата: {datetime.now().astimezone().date()}")


if __name__ == "__main__":
    main()

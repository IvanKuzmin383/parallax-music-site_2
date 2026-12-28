# Экспорт визуализатора на Ubuntu 24.04

Один контейнер `visualizer-worker` обслуживает все процессы сайта на одной машине. Здесь нужны Docker Engine с cgroup v2 и Docker Compose v2 с поддержкой `cgroup: private`. Веб-приложение и БД работают отдельно. Локальный диск с очередью должен быть доступен по одному и тому же пути из контейнера и с хоста.

## Перед запуском

Используйте согласованное окружение, чистую рабочую копию, обновлённую через Git, и команды из корня проекта. Подставьте имя системного пользователя веб-процессов вместо `WEB_USER`. Выберите непривилегированную учётную запись. Проверьте владельца уже существующего каталога перед повторной настройкой.

```sh
export VISUALIZER_UID="$(id -u WEB_USER)"
export VISUALIZER_GID="$(id -g WEB_USER)"
export VISUALIZER_IMAGE_TAG="$(git rev-parse --short HEAD)"
export VISUALIZER_JOB_ROOT=/var/lib/parallax/visualizer
export VISUALIZER_QUEUE_LIMIT=3
export VISUALIZER_MIN_FREE_BYTES=2147483648
sudo install -d -m 0700 -o "$VISUALIZER_UID" -g "$VISUALIZER_GID" "$VISUALIZER_JOB_ROOT"
docker info --format '{{.CgroupVersion}}'
docker compose version
```

В конфигурации **каждого веб-процесса** задайте те же `VISUALIZER_JOB_ROOT`, `VISUALIZER_QUEUE_LIMIT` и `VISUALIZER_MIN_FREE_BYTES`. Переменные текущей оболочки не изменяют окружение уже запущенного сайта. По умолчанию помимо одного активного задания допускаются три ожидающих. На диске сохраняется резерв 2 ГиБ. Закройте каталог очереди от публичной раздачи и резервного копирования пользовательских файлов.

## Входящий запрос через Nginx

`POST /api/visualizer/jobs` передаёт аудио до 80 МиБ, обложку и логотип до 20 МиБ каждый. С учётом полей и границ multipart предел всего тела запроса равен 121 МиБ. Проверьте конфигурацию всех обратных прокси перед Next.js. В репозитории есть [старый пример для AdminVPS](./migration-amvera-to-adminvps.md) с 150M. Фактический лимит на текущем сервере надо проверить отдельно.

```sh
sudo nginx -T 2>&1 | grep -E 'server_name|location |client_max_body_size|client_body_timeout|proxy_request_buffering'
```

Для маршрута загрузки задайте [`client_max_body_size 121m`](https://nginx.org/ru/docs/http/ngx_http_core_module.html#client_max_body_size). Меньший лимит приведёт к ответу 413 до обработки файла сайтом. Сохраните действующие заголовки, проксирование и ограничения доступа. Не снижайте лимиты других маршрутов при настройке общего `location /`. Перед применением конфигурации проверьте её через `sudo nginx -t`. При стандартной [буферизации Nginx](https://nginx.org/ru/docs/http/ngx_http_proxy_module.html#proxy_request_buffering) учитывайте дополнительный временный файл на диске для каждой одновременной загрузки.

В [next.config.mjs](../next.config.mjs) задано `proxyClientMaxBodySize: '120mb'`. Этот [параметр Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/proxyClientMaxBodySize) относится к буферу Proxy. Маршруты API исключены из `matcher` в [proxy.ts](../proxy.ts). Лимит 121 МиБ проверяется отдельно в [обработчике заказа](../app/api/visualizer/jobs/route.ts), в том числе при передаче потока без Content-Length. Проверьте через внешний адрес тестового контура обычную загрузку и отказ с кодом 413 при превышении 121 МиБ.

## Сборка и запуск

```sh
render_compose() { docker compose --env-file /dev/null -f deploy/visualizer/compose.yaml "$@"; }
render_compose config --quiet
render_compose build visualizer-worker
render_compose up -d --no-build visualizer-worker
render_compose ps
render_compose logs --tail 30 visualizer-worker
```

Образ запускает `flock --nonblock --no-fork /var/lib/parallax/visualizer/.worker.lock node --import tsx scripts/visualizer/worker.ts`. Команда [flock из util-linux](https://man7.org/linux/man-pages/man1/flock.1.html) захватывает исключительную блокировку файла на общем локальном диске. При успехе Node наследует открытый дескриптор, при конфликте второй экземпляр сразу завершается. После закрытия последнего дескриптора ядро снимает блокировку. Сам файл может остаться на диске. Никогда не удаляйте и не заменяйте его во время работы. Новый файл получает другой inode, что позволяет обойти блокировку. Не запускайте дополнительные реплики и не переопределяйте команду контейнера.

Контейнер работает без внешней сети. Браузер берётся из `VISUALIZER_CHROME=/usr/bin/chromium`, FFmpeg и FFprobe доступны через `PATH`. Шрифты Manrope и Raleway загружаются из образа. Для Arial, Georgia и Courier New используются системные замены. Начертание системных шрифтов может немного отличаться от Windows.

## Проверка после запуска

```sh
render_compose exec -T visualizer-worker cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.swap.max
render_compose exec -T visualizer-worker stat -c '%y' /var/lib/parallax/visualizer/heartbeat
render_compose top visualizer-worker
```

Для периода 100000 мкс ожидаются строки `200000 100000`, `3221225472` и `0`. [Совпадающие лимиты памяти и суммы памяти со swap в Docker](https://docs.docker.com/engine/containers/resource_constraints/#--memory-swap-details) отключают swap. Эти пределы общие для Node, сборщика Remotion, Chromium, FFmpeg и дочерних процессов. [Файлы cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) проверяет `verifyRenderLimits()`. Отсутствие нужных файлов или другая квота блокирует запуск. Для локальной проверки в Windows запускайте тот же контейнер Linux через Docker Desktop.

Проверьте, что время `heartbeat` обновляется. Выполните короткий экспорт с сайта, дождитесь результата и проверьте скачивание MP4 со звуком. Во время экспорта посмотрите список процессов и пиковое потребление памяти через `render_compose exec -T visualizer-worker cat /sys/fs/cgroup/memory.peak`.

## Остановка и откат

Приостановите приём новых заявок и дождитесь завершения активных задач. Сохраните каталог очереди, включая результаты с ещё действующими ссылками. Верните предыдущую согласованную версию сайта и конфигурации через Git. Используйте сохранённый тег совместимого образа из предыдущего запуска.

```sh
render_compose stop visualizer-worker
export VISUALIZER_IMAGE_TAG=PREVIOUS_GIT_SHA
render_compose up -d --no-build visualizer-worker
render_compose logs --tail 30 visualizer-worker
```

Если предыдущий релиз ещё не поддерживал очередь, оставьте контейнер остановленным. После отката к совместимой версии повторите проверку лимитов, доступности очереди и короткий экспорт до возобновления приёма заявок.

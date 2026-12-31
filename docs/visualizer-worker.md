# Экспорт визуализатора на Ubuntu 24.04

На тестовом сервере сайт по-прежнему запускает PM2. Для создания MP4 используется одна [служба systemd](../deploy/visualizer/parallax-visualizer.service) на той же машине. У неё отдельная системная учётная запись без входа, закрытое хранилище, временная папка и только локальная сеть внутри службы. Сайт и БД не входят в лимиты рендера. Docker на стейдже не нужен.

## Подготовка на стейдже

Проверьте сервер, согласованную ветку и чистоту отслеживаемых файлов. Обновляйте проект только через Git. Команды запускаются из корня сайта. Для Node из /usr/bin нужны pnpm 9, tsx из devDependencies и штатные optional-зависимости Remotion. До запуска службы проверьте наличие FFmpeg, FFprobe, fontconfig, DejaVu, Liberation и библиотек Chromium. При смене версии Remotion повторите подготовку его браузера.

```sh
pnpm install --frozen-lockfile --prod=false
browser=$(node -e 'require("@remotion/renderer").ensureBrowser({chromeMode:"headless-shell",logLevel:"error"}).then(b=>console.log(b.path))')
test -x "$browser" && "$browser" --version && ln -sfn "$browser" node_modules/.remotion/visualizer-chrome
ffmpeg -version
ffprobe -version
systemd-analyze verify deploy/visualizer/parallax-visualizer.service
systemd-sysusers "$PWD/deploy/visualizer/sysusers.conf"
install -m 0644 deploy/visualizer/parallax-visualizer.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now parallax-visualizer
```

При первом запуске убедитесь, что имя пользователя, имя службы и каталог очереди свободны. Служба создаёт приватный каталог с режимом 2700. Setgid передаёт группу исполнителя новым файлам. На этом контуре существующий веб-процесс запущен от root. Только в нём задайте GID группы исполнителя. Веб-процесс проверяет группу и выдаёт ей доступ к заданиям, сохраняя для остальных пользователей запрет на вход в хранилище. Если оба процесса работают от одного непривилегированного пользователя, переменную VISUALIZER_QUEUE_GID оставьте пустой.

После сборки сайта и проверки heartbeat передайте PM2 переменные экспорта, сохранив остальное окружение приложения.

```sh
export VISUALIZER_JOB_ROOT=/var/lib/parallax-visualizer
export VISUALIZER_QUEUE_GID="$(id -g pm-visualizer)"
export VISUALIZER_QUEUE_LIMIT=3
export VISUALIZER_MIN_FREE_BYTES=2147483648
pm2 restart parallaxmusic --update-env
pm2 save
```

Одновременно выполняется один заказ, до трёх ждут. Резерв свободного места составляет 2 ГиБ. Не удаляйте .worker.lock и не меняйте путь к нему во время работы. Блокировку держит процесс Node через flock. Закройте хранилище от публичной раздачи и резервного копирования пользовательских файлов.

## Входящий запрос через Nginx

На стейдже подключите [правило для загрузки](../deploy/visualizer/nginx-upload.conf) в HTTPS-блоке radioy.ru рядом с основным location. Перед подключением сравните заголовки с текущей конфигурацией. Сохраните копию исходного файла вне sites-enabled.

`POST /api/visualizer/jobs` передаёт аудио до 80 МиБ, обложку и логотип до 20 МиБ каждый. С учётом полей и границ multipart предел всего тела запроса равен 121 МиБ. Проверьте конфигурацию всех обратных прокси перед Next.js. В репозитории есть [старый пример для AdminVPS](./migration-amvera-to-adminvps.md) с 150M. Фактический лимит на текущем сервере надо проверить отдельно.

```sh
sudo nginx -T 2>&1 | grep -E 'server_name|location |client_max_body_size|client_body_timeout|proxy_request_buffering'
```

Для маршрута загрузки задайте [`client_max_body_size 121m`](https://nginx.org/ru/docs/http/ngx_http_core_module.html#client_max_body_size). Меньший лимит приведёт к ответу 413 до обработки файла сайтом. Сохраните действующие заголовки, проксирование и ограничения доступа. Не снижайте лимиты других маршрутов при настройке общего `location /`. Перед применением конфигурации проверьте её через `sudo nginx -t`. При стандартной [буферизации Nginx](https://nginx.org/ru/docs/http/ngx_http_proxy_module.html#proxy_request_buffering) учитывайте дополнительный временный файл на диске для каждой одновременной загрузки.

В [next.config.mjs](../next.config.mjs) задано `proxyClientMaxBodySize: '120mb'`. Этот [параметр Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/proxyClientMaxBodySize) относится к буферу Proxy. Маршруты API исключены из `matcher` в [proxy.ts](../proxy.ts). Лимит 121 МиБ проверяется отдельно в [обработчике заказа](../app/api/visualizer/jobs/route.ts), в том числе при передаче потока без Content-Length. Проверьте через внешний адрес тестового контура обычную загрузку и отказ с кодом 413 при превышении 121 МиБ.

## Проверка и остановка

```sh
systemctl is-active parallax-visualizer
journalctl -u parallax-visualizer -n 10 --no-pager
group=/sys/fs/cgroup/system.slice/parallax-visualizer.service
cat "$group/cpu.max" "$group/memory.max" "$group/memory.swap.max"
stat -c '%U %G %a %n' /var/lib/parallax-visualizer
stat -c '%y' /var/lib/parallax-visualizer/heartbeat
```

Проверьте отношение квоты CPU к периоду 2, лимит памяти 3221225472 байта, swap 0 и обновление heartbeat каждые 10 секунд. Проверьте два коротких экспорта с разными шаблонами, доступ владельца к MP4 со звуком, отказ постороннему и очистку исходников. Сравните с memory.peak и проверьте отклик сайта под нагрузкой.

Для обновления дождитесь завершения активных задач. После обновления через Git, установки зависимостей и проверки конфигурации перезапустите службу командой `systemctl restart parallax-visualizer`. При откате остановите службу через `systemctl stop parallax-visualizer`, сохраните каталог очереди и верните совместимую конфигурацию из согласованной версии Git. Повторите проверку лимитов и экспорта. Если сайт больше не поддерживает очередь, оставьте службу остановленной.

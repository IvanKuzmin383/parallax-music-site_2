# Nginx GeoIP для аналитики смартлинков

Приложение читает страну/город из `X-Geo-Country` / `X-Geo-City`
(`readGeoFromHeaders` в `lib/smartlink-analytics.ts`).

Фрагменты: [`nginx-geoip.conf`](./nginx-geoip.conf). Скрипт для теста: `scripts/setup-nginx-geoip-staging.sh`.

## Быстрый старт (страна, без MaxMind)

На ВМ с nginx перед Next:

```bash
apt update
apt install -y libnginx-mod-http-geoip geoip-database
```

1. `/etc/nginx/conf.d/00-geoip.conf` - `geoip_country /usr/share/GeoIP/GeoIP.dat;`
2. snippet `proxy-geo-headers.conf` - выставляет `X-Geo-Country $geoip_country_code`, сбрасывает чужие geo-заголовки
3. В каждом `location /` с `proxy_pass`: `include /etc/nginx/snippets/proxy-geo-headers.conf;`
4. `nginx -t && systemctl reload nginx`

Город пока пустой (в Ubuntu `geoip-database` только Country).

## Город (MaxMind GeoLite2)

1. Аккаунт GeoLite2 + `geoipupdate` → `GeoLite2-Country.mmdb` / `GeoLite2-City.mmdb`
2. Модуль `libnginx-mod-http-geoip2` и блоки `geoip2` из `nginx-geoip.conf`
3. В snippet: `X-Geo-City $geoip2_data_city_name`

## Важно

- Country/city только из заголовков прокси, не из body события.
- Старые события без geo не дозаполнятся - смотри новые визиты.
- Прод (Yandex Cloud): тот же snippet; SSH на `111.88.251.195` на момент настройки мог быть недоступен - повторить там вручную.
#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/nginx/conf.d /etc/nginx/snippets

cat > /etc/nginx/conf.d/00-geoip.conf <<'EOF'
# Country from Ubuntu geoip-database (legacy .dat). City - optional GeoLite2 later.
geoip_country /usr/share/GeoIP/GeoIP.dat;
EOF

cat > /etc/nginx/snippets/proxy-geo-headers.conf <<'EOF'
# Anti-spoof + GeoIP for smartlink analytics
proxy_set_header CF-IPCountry "";
proxy_set_header CF-IPCity "";
proxy_set_header X-Vercel-IP-Country "";
proxy_set_header X-Vercel-IP-City "";
proxy_set_header CloudFront-Viewer-Country "";
proxy_set_header CloudFront-Viewer-City "";
proxy_set_header X-Geo-Country $geoip_country_code;
proxy_set_header X-Geo-City "";
EOF

SITE_AVAIL=/etc/nginx/sites-available/parallaxmusic
SITE_ENABLED=/etc/nginx/sites-enabled/parallaxmusic
INCLUDE_LINE='        include /etc/nginx/snippets/proxy-geo-headers.conf;'
NEEDLE='        proxy_set_header X-Forwarded-Proto $scheme;'

if [[ ! -f "$SITE_AVAIL" ]]; then
  echo "missing $SITE_AVAIL" >&2
  exit 1
fi

if grep -q 'snippets/proxy-geo-headers.conf' "$SITE_AVAIL"; then
  echo "site already includes geo headers"
else
  # Insert include after every X-Forwarded-Proto in proxy locations
  awk -v needle="$NEEDLE" -v inc="$INCLUDE_LINE" '
    {
      print
      if ($0 == needle) print inc
    }
  ' "$SITE_AVAIL" > /tmp/parallaxmusic.nginx.new
  mv /tmp/parallaxmusic.nginx.new "$SITE_AVAIL"
  echo "patched $SITE_AVAIL"
fi

if [[ -L "$SITE_ENABLED" ]]; then
  echo "sites-enabled is symlink - ok"
elif [[ -f "$SITE_ENABLED" ]]; then
  cp -f "$SITE_AVAIL" "$SITE_ENABLED"
  echo "synced sites-enabled copy"
fi

nginx -t
systemctl reload nginx
echo RELOAD_OK
grep -n 'proxy-geo\|X-Geo\|geoip_country' "$SITE_ENABLED" /etc/nginx/conf.d/00-geoip.conf /etc/nginx/snippets/proxy-geo-headers.conf || true

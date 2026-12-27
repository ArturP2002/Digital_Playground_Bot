#!/bin/sh
set -eu

ORIGIN="${PUBLIC_ORIGIN:-https://localhost}"
ICON="${ORIGIN}/assets/home/hero-gift.webp"
cat > /usr/share/nginx/html/tonconnect-manifest.json <<EOF
{
  "url": "${ORIGIN}",
  "name": "Digital Playground",
  "iconUrl": "${ICON}"
}
EOF

exec nginx -g 'daemon off;'

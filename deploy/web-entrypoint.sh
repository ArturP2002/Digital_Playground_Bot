#!/bin/sh
set -eu

ORIGIN="${PUBLIC_ORIGIN:-}"
if [ -z "$ORIGIN" ]; then
  echo "PUBLIC_ORIGIN обязателен для TON Connect manifest." >&2
  exit 1
fi

case "$ORIGIN" in
  *localhost*|*127.0.0.1*|*0.0.0.0*)
    echo "PUBLIC_ORIGIN не должен указывать на localhost." >&2
    exit 1
    ;;
esac

case "$ORIGIN" in
  https://*) ;;
  *)
    echo "PUBLIC_ORIGIN должен быть HTTPS URL." >&2
    exit 1
    ;;
esac

case "$ORIGIN" in
  *\"*|*\\*|*'*)
    echo "PUBLIC_ORIGIN содержит недопустимые символы для JSON manifest." >&2
    exit 1
    ;;
esac

ICON="${ORIGIN}/assets/home/hero-gift.webp"
# ORIGIN уже проверен: только HTTPS без кавычек и слэшей, JSON безопасен.
cat > /usr/share/nginx/html/tonconnect-manifest.json <<EOF
{
  "url": "${ORIGIN}",
  "name": "Digital Playground",
  "iconUrl": "${ICON}"
}
EOF

if grep -Eiq 'localhost|127\.0\.0\.1' /usr/share/nginx/html/tonconnect-manifest.json; then
  echo "Опубликованный TON Connect manifest содержит localhost." >&2
  exit 1
fi

exec nginx -g 'daemon off;'

#!/bin/bash
# ftp.h4ru.xyz 를 라즈베리파이 nginx 에 추가해요.  사용법:  sudo bash install-pi.sh
# 실패하면 자동으로 되돌려요.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "sudo 로 실행해 주세요:  sudo bash $0"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
CONF=/etc/nginx/sites-available/ftp.h4ru.xyz
LINK=/etc/nginx/sites-enabled/ftp.h4ru.xyz
OLD=""
[ -f "$CONF" ] && OLD="$(mktemp)" && cp "$CONF" "$OLD"
install -m 644 "$HERE/ftp.h4ru.xyz.conf" "$CONF"
ln -sf "$CONF" "$LINK"
if nginx -t; then
  systemctl reload nginx
  echo "✔ ftp.h4ru.xyz 를 추가했어요."
else
  if [ -n "$OLD" ]; then cp "$OLD" "$CONF"; else rm -f "$CONF" "$LINK"; fi
  nginx -t && systemctl reload nginx
  echo "✖ 설정 검사에 실패해서 되돌렸어요. 위 오류를 Claude 에게 보여 주세요."
  exit 1
fi

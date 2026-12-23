#!/bin/sh
# macOS: çift tıklayın. Kapatmak için pencerede Ctrl+C.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js bulunamadı. https://nodejs.org adresinden Node 24 LTS kurun."
  exit 1
fi
exec node demo.mjs "$@"

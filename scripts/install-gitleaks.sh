#!/usr/bin/env bash
# Descarga gitleaks a .tools/bin (dentro del repo, ignorado por git) y verifica su checksum.
# Versión y checksums fijados: tomados de gitleaks_<versión>_checksums.txt del release oficial.
set -euo pipefail

VERSION="8.30.1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN_DIR="$ROOT/.tools/bin"

if [[ -x "$BIN_DIR/gitleaks" ]] && "$BIN_DIR/gitleaks" version 2>/dev/null | grep -q "$VERSION"; then
  echo "gitleaks $VERSION ya instalado en $BIN_DIR"
  exit 0
fi

case "$(uname -s)_$(uname -m)" in
  Darwin_arm64)  PLATFORM="darwin_arm64"; SHA="b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5" ;;
  Darwin_x86_64) PLATFORM="darwin_x64";   SHA="dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709" ;;
  Linux_x86_64)  PLATFORM="linux_x64";    SHA="551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb" ;;
  Linux_aarch64) PLATFORM="linux_arm64";  SHA="e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080" ;;
  *) echo "Plataforma no soportada: $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

FILE="gitleaks_${VERSION}_${PLATFORM}.tar.gz"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

curl -fsSL "https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/${FILE}" -o "$TMP/$FILE"

if command -v sha256sum >/dev/null; then
  ACTUAL="$(sha256sum "$TMP/$FILE" | awk '{print $1}')"
else
  ACTUAL="$(shasum -a 256 "$TMP/$FILE" | awk '{print $1}')"
fi
if [[ "$ACTUAL" != "$SHA" ]]; then
  echo "Checksum inválido para $FILE (esperado $SHA, obtenido $ACTUAL)" >&2
  exit 1
fi

mkdir -p "$BIN_DIR"
tar -xzf "$TMP/$FILE" -C "$TMP" gitleaks
mv "$TMP/gitleaks" "$BIN_DIR/gitleaks"
chmod +x "$BIN_DIR/gitleaks"
echo "gitleaks $VERSION instalado en $BIN_DIR"

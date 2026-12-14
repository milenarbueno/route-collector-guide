#!/usr/bin/env bash
set -u
raiz="$(git rev-parse --show-toplevel)"
lista="$raiz/.privado"
if [ ! -s "$lista" ]; then
  echo "Arquivo .privado não encontrado ou vazio: crie com um termo proibido por linha."
  exit 1
fi
arquivos="$( { git -C "$raiz" ls-files; git -C "$raiz" diff --cached --name-only; } | sort -u)"
achou=0
while IFS= read -r termo; do
  [ -z "$termo" ] && continue
  while IFS= read -r arq; do
    [ -f "$raiz/$arq" ] || continue
    if grep -qiF -- "$termo" "$raiz/$arq"; then
      echo "PROIBIDO em $arq: um termo da lista .privado"
      achou=1
    fi
  done <<< "$arquivos"
done < "$lista"
if command -v gitleaks > /dev/null; then
  gitleaks git --staged --no-banner "$raiz" || achou=1
fi
exit $achou
